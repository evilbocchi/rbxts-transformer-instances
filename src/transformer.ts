import { createRequire } from "module";
import path from "path";
import defaultTs from "typescript";
import { CREATABLE_INSTANCES } from "./instance-classes";

const CREATABLE_INSTANCE_SET = new Set<string>(CREATABLE_INSTANCES);

/**
 * This is the transformer's configuration, the values are passed from the tsconfig.
 */
export interface TransformerConfig {
	_: void;
}

/**
 * Optional extras passed by transformer hosts such as ts-patch.
 */
export interface TransformerExtras {
	ts?: typeof defaultTs;
}

function isMatchingTypeScript(candidate: unknown, file: defaultTs.SourceFile): candidate is typeof defaultTs {
	if (!candidate || typeof candidate !== "object") {
		return false;
	}

	const tsMod = candidate as Partial<typeof defaultTs>;
	return typeof tsMod.isSourceFile === "function" && tsMod.isSourceFile(file);
}

interface NodeModuleLike {
	filename?: string;
	exports?: unknown;
	require?: (id: string) => unknown;
}

interface NodeRequireLike {
	main?: NodeModuleLike;
	cache?: Record<string, NodeModuleLike | undefined>;
}

/**
 * Resolves the TypeScript compiler instance that produced `file` so SyntaxKind
 * checks and AST traversal stay in sync with the host compiler (e.g. roblox-ts).
 */
export function resolveTypeScript(
	program: defaultTs.Program | undefined,
	file: defaultTs.SourceFile,
	extras?: TransformerExtras,
): typeof defaultTs {
	if (extras?.ts) {
		return extras.ts;
	}

	const nodeRequire = require as unknown as NodeRequireLike;

	try {
		const mainTs = nodeRequire.main?.require?.("typescript");
		if (isMatchingTypeScript(mainTs, file)) {
			return mainTs;
		}
	} catch {
		// Ignore if require.main cannot resolve typescript
	}

	try {
		const cwd = program?.getCurrentDirectory?.();
		if (cwd) {
			const projectRequire = createRequire(path.join(cwd, "package.json"));
			const projectTs = projectRequire("typescript");
			if (isMatchingTypeScript(projectTs, file)) {
				return projectTs;
			}
		}
	} catch {
		// Ignore if consumer project directory cannot resolve typescript
	}

	if (isMatchingTypeScript(defaultTs, file)) {
		return defaultTs;
	}

	try {
		const cache = nodeRequire.cache;
		if (cache) {
			for (const key of Object.keys(cache)) {
				const cached = cache[key];
				if (!cached?.filename || !/[\\/]typescript[\\/]lib[\\/]typescript\.js$/.test(cached.filename)) {
					continue;
				}
				if (isMatchingTypeScript(cached.exports, file)) {
					return cached.exports;
				}
			}
		}
	} catch {
		// Ignore cache inspection failures
	}

	return defaultTs;
}

/**
 * This is a utility object to pass around your dependencies.
 *
 * You can also use this object to store state, e.g prereqs.
 */
export class TransformContext {
	public factory: defaultTs.NodeFactory;

	constructor(
		public program: defaultTs.Program,
		public context: defaultTs.TransformationContext,
		public config: TransformerConfig,
		public ts: typeof defaultTs = defaultTs,
	) {
		this.factory = context.factory;
	}

	/**
	 * Transforms the children of the specified node.
	 */
	transform<T extends defaultTs.Node>(node: T): T {
		return this.ts.visitEachChild(node, (child) => visitNode(this, child), this.context);
	}
}

function visitExpression(context: TransformContext, node: defaultTs.Expression): defaultTs.Expression {
	const { ts, factory } = context;

	// Check for new expressions (new Part())
	if (ts.isNewExpression(node)) {
		const { expression, arguments: args } = node;

		// Check if it's a simple identifier (e.g., Part, not Something.Part)
		if (ts.isIdentifier(expression)) {
			const className = expression.text;

			// Use the imported set of creatable instances
			if (CREATABLE_INSTANCE_SET.has(className)) {
				const transformedArgs = args ? args.map((arg) => visitExpression(context, arg)) : [];

				// Create new Instance("ClassName", ...args) expression
				return factory.updateNewExpression(
					node,
					factory.createIdentifier("Instance"),
					undefined,
					[factory.createStringLiteral(className), ...transformedArgs],
				);
			}
		}
	}

	// For other expressions, continue traversing
	return context.transform(node);
}

function visitNode(context: TransformContext, node: defaultTs.Node): defaultTs.Node | defaultTs.Node[] {
	if (context.ts.isExpression(node)) {
		return visitExpression(context, node);
	}

	// Continue traversing the AST
	return context.transform(node);
}

export default function (
	program: defaultTs.Program,
	config: TransformerConfig = { _: undefined },
	extras?: TransformerExtras,
): defaultTs.TransformerFactory<defaultTs.SourceFile> {
	return (context: defaultTs.TransformationContext) => {
		return (file: defaultTs.SourceFile) => {
			const tsInstance = resolveTypeScript(program, file, extras);
			const transformContext = new TransformContext(program, context, config, tsInstance);
			return transformContext.transform(file);
		};
	};
}

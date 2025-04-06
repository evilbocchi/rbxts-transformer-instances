import ts from "typescript";

/**
 * This is the transformer's configuration, the values are passed from the tsconfig.
 */
export interface TransformerConfig {
    _: void;
}

/**
 * This is a utility object to pass around your dependencies.
 *
 * You can also use this object to store state, e.g prereqs.
 */
export class TransformContext {
    public factory: ts.NodeFactory;

    constructor(
        public program: ts.Program,
        public context: ts.TransformationContext,
        public config: TransformerConfig,
    ) {
        this.factory = context.factory;
    }

    /**
     * Transforms the children of the specified node.
     */
    transform<T extends ts.Node>(node: T): T {
        return ts.visitEachChild(node, (node) => visitNode(this, node), this.context);
    }
}

function visitExpression(context: TransformContext, node: ts.Expression): ts.Expression {
    // Check for new expressions (new Part())
    if (ts.isNewExpression(node)) {
        const { expression, arguments: args } = node;
        
        // Check if it's a simple identifier (e.g., Part, not Something.Part)
        if (ts.isIdentifier(expression)) {
            const className = expression.text;
            
            // Check if it's an Instance-derived class (assuming basic Roblox classes for now)
            const instanceClasses = [
                "Part", "Model", "Folder", "Script", "LocalScript", "ModuleScript",
                "Frame", "TextLabel", "TextButton", "ImageLabel", "ImageButton",
                "Sound", "Animation", "BoolValue", "StringValue", "NumberValue",
                // Add more Roblox classes as needed
            ];
            
            if (instanceClasses.includes(className)) {
                const { factory } = context;
                
                // Create new Instance("ClassName") expression
                return factory.createNewExpression(
                    factory.createIdentifier("Instance"),
                    undefined,
                    [
                        factory.createStringLiteral(className),
                        ...(args || [])
                    ]
                );
            }
        }
    }

    // For other expressions, continue traversing
    return context.transform(node);
}

function visitNode(context: TransformContext, node: ts.Node): ts.Node | ts.Node[] {
    if (ts.isExpression(node)) {
        return visitExpression(context, node);
    }

    // Continue traversing the AST
    return context.transform(node);
}

export default function(program: ts.Program, config: TransformerConfig = { _: undefined }) {
    return (context: ts.TransformationContext) => {
        const transformContext = new TransformContext(program, context, config);
        return (file: ts.SourceFile) => {
            return ts.visitNode(file, (node) => visitNode(transformContext, node));
        };
    };
}
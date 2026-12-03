import * as ts from 'typescript';
import transformer, { type TransformerExtras } from '../src/index';

function transpile(source: string, extras?: TransformerExtras): string {
	const program = ts.createProgram([], {});
	const result = ts.transpileModule(source, {
		compilerOptions: {
			target: ts.ScriptTarget.ESNext,
			module: ts.ModuleKind.CommonJS,
		},
		transformers: {
			before: [transformer(program, undefined, extras)],
		},
	});

	return result.outputText;
}

describe('rbxts-transformer-instances', () => {
	test('transforms new Part() to new Instance("Part")', () => {
		const source = `const part = new Part();`;
		const result = transpile(source);

		expect(result).toContain('const part = new Instance("Part")');
	});

	test('transforms new instances with arguments', () => {
		const source = `const model = new Model("MyModel");`;
		const result = transpile(source);

		expect(result).toContain('const model = new Instance("Model", "MyModel")');
	});

	test('transforms nested instance constructors in arguments', () => {
		const source = `
			const part = new Part(new Folder());
			const nested = new Part(getParent(new Model()));
		`;
		const result = transpile(source);

		expect(result).toContain('const part = new Instance("Part", new Instance("Folder"))');
		expect(result).toContain('const nested = new Instance("Part", getParent(new Instance("Model")))');
	});

	test('preserves non-instance constructors', () => {
		const source = `const obj = new CustomClass();`;
		const result = transpile(source);

		expect(result).toContain('const obj = new CustomClass()');
	});

	test('handles multiple constructors in the same file', () => {
		const source = `
			const part = new Part();
			const obj = new CustomClass();
			const folder = new Folder("MyFolder");
		`;
		const result = transpile(source);

		expect(result).toContain('const part = new Instance("Part")');
		expect(result).toContain('const obj = new CustomClass()');
		expect(result).toContain('const folder = new Instance("Folder", "MyFolder")');
	});

	test('transforms instances in complex expressions', () => {
		const source = `
			function createParts() {
				return [new Part(), new Part(), new Model("MyModel")];
			}
		`;
		const result = transpile(source);

		expect(result).toContain('return [new Instance("Part"), new Instance("Part"), new Instance("Model", "MyModel")]');
	});

	test('uses host TypeScript instance provided via extras.ts', () => {
		let visitedWithHostTs = false;
		const hostTs: typeof ts = {
			...ts,
			visitEachChild: ((...args: Parameters<typeof ts.visitEachChild>) => {
				visitedWithHostTs = true;
				return ts.visitEachChild(...args);
			}) as typeof ts.visitEachChild,
		};

		const result = transpile(`const part = new Part();`, { ts: hostTs });

		expect(visitedWithHostTs).toBe(true);
		expect(result).toContain('const part = new Instance("Part")');
	});
});

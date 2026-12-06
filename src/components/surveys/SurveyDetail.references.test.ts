import { expect, it } from 'vitest';
import ts from 'typescript';
import { resolve } from 'node:path';

it('keeps survey render and editor callbacks free of undefined names', () => {
  const file = resolve('src/pages/SurveyDetail.tsx');
  const program = ts.createProgram([file], {
    noResolve: true, types: [], skipLibCheck: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    jsx: ts.JsxEmit.ReactJSX,
  });
  const errors = program.getSemanticDiagnostics(program.getSourceFile(file)!)
    .filter(diagnostic => [2304, 2552].includes(diagnostic.code))
    .map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
  expect(errors).toEqual([]);
});

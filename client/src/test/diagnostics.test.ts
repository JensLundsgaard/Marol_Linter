/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as vscode from 'vscode';
import * as assert from 'assert';
import { getDocUri, activate } from './helper';

suite('QMRL Linter Diagnostics', () => {

	test('Detects mismatched brackets', async () => {
		const docUri = getDocUri('test-brackets.qmrl');
		await testDiagnostics(docUri, [
			{
				message: 'Mismatched bracket: expected \']\' but found \'}\'',
				range: toRange(14, 0, 14, 1),
				severity: vscode.DiagnosticSeverity.Error,
				source: 'qmrl-linter'
			}
		]);
	});

	test('Detects missing required fields in GateRealization', async () => {
		const docUri = getDocUri('test-missing-fields.qmrl');
		await activate(docUri);

		const actualDiagnostics = vscode.languages.getDiagnostics(docUri);

		// Should have at least 2 errors (missing fields in both blocks)
		assert.ok(actualDiagnostics.length >= 2, `Expected at least 2 diagnostics, got ${actualDiagnostics.length}`);

		// Check for GateRealization missing fields
		const gateError = actualDiagnostics.find(d =>
			d.message.includes('GateRealization') && d.message.includes('routed_gates')
		);
		assert.ok(gateError, 'Should detect missing routed_gates in GateRealization');
		assert.equal(gateError!.severity, vscode.DiagnosticSeverity.Error);

		// Check for Transition missing fields
		const transitionError = actualDiagnostics.find(d =>
			d.message.includes('Transition') && d.message.includes('apply')
		);
		assert.ok(transitionError, 'Should detect missing apply in Transition');
		assert.equal(transitionError!.severity, vscode.DiagnosticSeverity.Error);
	});

	test('No errors in valid QMRL file', async () => {
		const docUri = getDocUri('test-valid.qmrl');
		await testDiagnostics(docUri, []);
	});

	test('Warns about missing type annotations in data field', async () => {
		const docUri = getDocUri('test-type-annotations.qmrl');
		await activate(docUri);

		const actualDiagnostics = vscode.languages.getDiagnostics(docUri);

		// Should have warnings for parameters without type annotations
		const typeWarnings = actualDiagnostics.filter(d =>
			d.message.includes('should include type annotation') &&
			d.severity === vscode.DiagnosticSeverity.Warning
		);

		assert.ok(typeWarnings.length >= 3, `Expected at least 3 type annotation warnings, got ${typeWarnings.length}`);
	});

	test('Validates real QMRL files without errors', async () => {
		const validFiles = ['nisq.qmrl', 'ilq.qmrl'];

		for (const file of validFiles) {
			const docUri = getDocUri(file);
			await activate(docUri);

			const actualDiagnostics = vscode.languages.getDiagnostics(docUri);
			const errors = actualDiagnostics.filter(d => d.severity === vscode.DiagnosticSeverity.Error);

			assert.equal(errors.length, 0, `${file} should not have errors, but found: ${errors.map(e => e.message).join(', ')}`);
		}
	});
});

function toRange(sLine: number, sChar: number, eLine: number, eChar: number) {
	const start = new vscode.Position(sLine, sChar);
	const end = new vscode.Position(eLine, eChar);
	return new vscode.Range(start, end);
}

async function testDiagnostics(docUri: vscode.Uri, expectedDiagnostics: vscode.Diagnostic[]) {
	await activate(docUri);

	const actualDiagnostics = vscode.languages.getDiagnostics(docUri);

	assert.equal(actualDiagnostics.length, expectedDiagnostics.length,
		`Expected ${expectedDiagnostics.length} diagnostics, got ${actualDiagnostics.length}. Actual: ${actualDiagnostics.map(d => d.message).join(', ')}`);

	expectedDiagnostics.forEach((expectedDiagnostic, i) => {
		const actualDiagnostic = actualDiagnostics[i];
		assert.equal(actualDiagnostic.message, expectedDiagnostic.message);
		assert.deepEqual(actualDiagnostic.range, expectedDiagnostic.range);
		assert.equal(actualDiagnostic.severity, expectedDiagnostic.severity);
	});
}
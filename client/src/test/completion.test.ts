/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

import * as vscode from 'vscode';
import * as assert from 'assert';
import { getDocUri, activate } from './helper';

suite('QMRL Completion', () => {

	test('Provides QMRL block completions', async () => {
		const docUri = getDocUri('test-completion.qmrl');
		await activate(docUri);

		const actualCompletionList = (await vscode.commands.executeCommand(
			'vscode.executeCompletionItemProvider',
			docUri,
			new vscode.Position(0, 0)
		)) as vscode.CompletionList;

		// Should have QMRL-specific completions
		assert.ok(actualCompletionList.items.length >= 6, `Expected at least 6 completions, got ${actualCompletionList.items.length}`);

		// Check for specific QMRL blocks
		const blockLabels = actualCompletionList.items.map(item => item.label);
		assert.ok(blockLabels.includes('GateRealization'), 'Should include GateRealization');
		assert.ok(blockLabels.includes('Transition'), 'Should include Transition');
		assert.ok(blockLabels.includes('Architecture'), 'Should include Architecture');
		assert.ok(blockLabels.includes('Step'), 'Should include Step');
	});

	test('Provides QMRL field completions', async () => {
		const docUri = getDocUri('test-completion.qmrl');
		await activate(docUri);

		const actualCompletionList = (await vscode.commands.executeCommand(
			'vscode.executeCompletionItemProvider',
			docUri,
			new vscode.Position(0, 0)
		)) as vscode.CompletionList;

		// Check for field completions
		const fieldLabels = actualCompletionList.items.map(item => item.label);
		assert.ok(fieldLabels.includes('routed_gates'), 'Should include routed_gates field');
		assert.ok(fieldLabels.includes('realize_gate'), 'Should include realize_gate field');
		assert.ok(fieldLabels.includes('get_transitions'), 'Should include get_transitions field');
		assert.ok(fieldLabels.includes('apply'), 'Should include apply field');
		assert.ok(fieldLabels.includes('cost'), 'Should include cost field');
	});

	test('QMRL completions have correct kinds', async () => {
		const docUri = getDocUri('test-completion.qmrl');
		await activate(docUri);

		const actualCompletionList = (await vscode.commands.executeCommand(
			'vscode.executeCompletionItemProvider',
			docUri,
			new vscode.Position(0, 0)
		)) as vscode.CompletionList;

		// Check that blocks are marked as Keywords
		const gateRealization = actualCompletionList.items.find(item => item.label === 'GateRealization');
		assert.ok(gateRealization, 'Should have GateRealization completion');
		assert.equal(gateRealization!.kind, vscode.CompletionItemKind.Keyword, 'GateRealization should be a Keyword');

		// Check that fields are marked as Properties
		const routedGates = actualCompletionList.items.find(item => item.label === 'routed_gates');
		assert.ok(routedGates, 'Should have routed_gates completion');
		assert.equal(routedGates!.kind, vscode.CompletionItemKind.Property, 'routed_gates should be a Property');
	});
});

suite('Legacy Completion', () => {
	const docUri = getDocUri('completion.txt');

	test('Completes JS/TS in txt file', async () => {
		await testCompletion(docUri, new vscode.Position(0, 0), {
			items: [
				{ label: 'JavaScript', kind: vscode.CompletionItemKind.Text },
				{ label: 'TypeScript', kind: vscode.CompletionItemKind.Text }
			]
		});
	});
});

async function testCompletion(
	docUri: vscode.Uri,
	position: vscode.Position,
	expectedCompletionList: vscode.CompletionList
) {
	await activate(docUri);

	// Executing the command `vscode.executeCompletionItemProvider` to simulate triggering completion
	const actualCompletionList = (await vscode.commands.executeCommand(
		'vscode.executeCompletionItemProvider',
		docUri,
		position
	)) as vscode.CompletionList;

	assert.ok(actualCompletionList.items.length >= 2);
	expectedCompletionList.items.forEach((expectedItem, i) => {
		const actualItem = actualCompletionList.items[i];
		assert.equal(actualItem.label, expectedItem.label);
		assert.equal(actualItem.kind, expectedItem.kind);
	});
}

/* --------------------------------------------------------------------------------------------
 * Copyright (c) Microsoft Corporation. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */
import {
	createConnection,
	TextDocuments,
	Diagnostic,
	DiagnosticSeverity,
	ProposedFeatures,
	InitializeParams,
	DidChangeConfigurationNotification,
	CompletionItem,
	CompletionItemKind,
	TextDocumentPositionParams,
	TextDocumentSyncKind,
	InitializeResult,
	DocumentDiagnosticReportKind,
	type DocumentDiagnosticReport
} from 'vscode-languageserver/node';

import {
	TextDocument
} from 'vscode-languageserver-textdocument';

// Create a connection for the server, using Node's IPC as a transport.
// Also include all preview / proposed LSP features.
const connection = createConnection(ProposedFeatures.all);

// Create a simple text document manager.
const documents = new TextDocuments(TextDocument);

let hasConfigurationCapability = false;
let hasWorkspaceFolderCapability = false;
let hasDiagnosticRelatedInformationCapability = false;

connection.onInitialize((params: InitializeParams) => {
	const capabilities = params.capabilities;

	// Does the client support the `workspace/configuration` request?
	// If not, we fall back using global settings.
	hasConfigurationCapability = !!(
		capabilities.workspace && !!capabilities.workspace.configuration
	);
	hasWorkspaceFolderCapability = !!(
		capabilities.workspace && !!capabilities.workspace.workspaceFolders
	);
	hasDiagnosticRelatedInformationCapability = !!(
		capabilities.textDocument &&
		capabilities.textDocument.publishDiagnostics &&
		capabilities.textDocument.publishDiagnostics.relatedInformation
	);

	const result: InitializeResult = {
		capabilities: {
			textDocumentSync: TextDocumentSyncKind.Incremental,
			// Tell the client that this server supports code completion.
			completionProvider: {
				resolveProvider: true
			},
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false
			}
		}
	};
	if (hasWorkspaceFolderCapability) {
		result.capabilities.workspace = {
			workspaceFolders: {
				supported: true
			}
		};
	}
	return result;
});

connection.onInitialized(() => {
	if (hasConfigurationCapability) {
		// Register for all configuration changes.
		connection.client.register(DidChangeConfigurationNotification.type, undefined);
	}
	if (hasWorkspaceFolderCapability) {
		connection.workspace.onDidChangeWorkspaceFolders(_event => {
			connection.console.log('Workspace folder change event received.');
		});
	}
});

// The example settings
interface ExampleSettings {
	maxNumberOfProblems: number;
}

// The global settings, used when the `workspace/configuration` request is not supported by the client.
// Please note that this is not the case when using this server with the client provided in this example
// but could happen with other clients.
const defaultSettings: ExampleSettings = { maxNumberOfProblems: 1000 };
let globalSettings: ExampleSettings = defaultSettings;

// Cache the settings of all open documents
const documentSettings = new Map<string, Thenable<ExampleSettings>>();

connection.onDidChangeConfiguration(change => {
	if (hasConfigurationCapability) {
		// Reset all cached document settings
		documentSettings.clear();
	} else {
		globalSettings = (
			(change.settings.languageServerExample || defaultSettings)
		);
	}
	// Refresh the diagnostics since the `maxNumberOfProblems` could have changed.
	// We could optimize things here and re-fetch the setting first can compare it
	// to the existing setting, but this is out of scope for this example.
	connection.languages.diagnostics.refresh();
});

function getDocumentSettings(resource: string): Thenable<ExampleSettings> {
	if (!hasConfigurationCapability) {
		return Promise.resolve(globalSettings);
	}
	let result = documentSettings.get(resource);
	if (!result) {
		result = connection.workspace.getConfiguration({
			scopeUri: resource,
			section: 'languageServerExample'
		});
		documentSettings.set(resource, result);
	}
	return result;
}

// Only keep settings for open documents
documents.onDidClose(e => {
	documentSettings.delete(e.document.uri);
});


connection.languages.diagnostics.on(async (params) => {
	const document = documents.get(params.textDocument.uri);
	if (document !== undefined) {
		return {
			kind: DocumentDiagnosticReportKind.Full,
			items: await validateTextDocument(document)
		} satisfies DocumentDiagnosticReport;
	} else {
		// We don't know the document. We can either try to read it from disk
		// or we don't report problems for it. GGGGGGGG
		return {
			kind: DocumentDiagnosticReportKind.Full,
			items: []
		} satisfies DocumentDiagnosticReport;
	}
});

// The content of a text document has changed. This event is emitted
// when the text document first opened or when its content has changed.
documents.onDidChangeContent(change => {
	validateTextDocument(change.document);
});

async function validateTextDocument(textDocument: TextDocument): Promise<Diagnostic[]> {
	const settings = await getDocumentSettings(textDocument.uri);
	const text = textDocument.getText();
	const diagnostics: Diagnostic[] = [];

	// Only validate .qmrl files
	if (!textDocument.uri.endsWith('.qmrl')) {
		return diagnostics;
	}

	let problems = 0;

	// Validate bracket matching
	const bracketDiagnostics = validateBrackets(text, textDocument);
	diagnostics.push(...bracketDiagnostics);
	problems += bracketDiagnostics.length;

	// Validate block structure
	const blockDiagnostics = validateBlocks(text, textDocument);
	diagnostics.push(...blockDiagnostics);
	problems += blockDiagnostics.length;

	// Validate field requirements
	const fieldDiagnostics = validateRequiredFields(text, textDocument);
	diagnostics.push(...fieldDiagnostics);
	problems += fieldDiagnostics.length;

	// Validate syntax patterns
	const syntaxDiagnostics = validateSyntax(text, textDocument);
	diagnostics.push(...syntaxDiagnostics);
	problems += syntaxDiagnostics.length;

	// Limit the number of problems reported
	return diagnostics.slice(0, settings.maxNumberOfProblems);
}

function validateBrackets(text: string, textDocument: TextDocument): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	const stack: { char: string; pos: number }[] = [];
	const pairs: { [key: string]: string } = {
		'[': ']',
		'{': '}',
		'(': ')'
	};

	// Skip embedded Rust code blocks
	const rustBlockPattern = /\{\{[\s\S]*?\}\}/g;
	const rustBlocks: { start: number; end: number }[] = [];
	let match;
	while ((match = rustBlockPattern.exec(text)) !== null) {
		rustBlocks.push({ start: match.index, end: match.index + match[0].length });
	}

	const isInRustBlock = (pos: number): boolean => {
		return rustBlocks.some(block => pos >= block.start && pos < block.end);
	};

	for (let i = 0; i < text.length; i++) {
		if (isInRustBlock(i)) continue;

		const char = text[i];
		if (['[', '{', '('].includes(char)) {
			stack.push({ char, pos: i });
		} else if ([']', '}', ')'].includes(char)) {
			if (stack.length === 0) {
				diagnostics.push({
					severity: DiagnosticSeverity.Error,
					range: {
						start: textDocument.positionAt(i),
						end: textDocument.positionAt(i + 1)
					},
					message: `Unmatched closing bracket '${char}'`,
					source: 'qmrl-linter'
				});
			} else {
				const last = stack.pop()!;
				if (pairs[last.char] !== char) {
					diagnostics.push({
						severity: DiagnosticSeverity.Error,
						range: {
							start: textDocument.positionAt(i),
							end: textDocument.positionAt(i + 1)
						},
						message: `Mismatched bracket: expected '${pairs[last.char]}' but found '${char}'`,
						source: 'qmrl-linter'
					});
				}
			}
		}
	}

	// Check for unclosed brackets
	for (const item of stack) {
		diagnostics.push({
			severity: DiagnosticSeverity.Error,
			range: {
				start: textDocument.positionAt(item.pos),
				end: textDocument.positionAt(item.pos + 1)
			},
			message: `Unclosed bracket '${item.char}'`,
			source: 'qmrl-linter'
		});
	}

	return diagnostics;
}

function validateBlocks(text: string, textDocument: TextDocument): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];

	// Define valid block types
	const validBlocks = ['GateRealization', 'Transition', 'Architecture', 'Arch', 'Step',
						 'RouteInfo', 'TransitionInfo', 'ArchInfo', 'StateInfo'];

	// Check for invalid block declarations
	const invalidBlockPattern = /^[A-Z][a-zA-Z]*\s*[\[:](?!\s*$)/gm;
	let match;

	while ((match = invalidBlockPattern.exec(text)) !== null) {
		const blockName = match[0].split(/[\[:]/)[0].trim();

		if (!validBlocks.includes(blockName)) {
			diagnostics.push({
				severity: DiagnosticSeverity.Warning,
				range: {
					start: textDocument.positionAt(match.index),
					end: textDocument.positionAt(match.index + blockName.length)
				},
				message: `Unknown block type '${blockName}'. Valid types: ${validBlocks.join(', ')}`,
				source: 'qmrl-linter'
			});
		}
	}

	return diagnostics;
}

function validateRequiredFields(text: string, textDocument: TextDocument): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];

	// Define required fields for each block type
	const blockRequirements: { [key: string]: { required: string[]; optional: string[] } } = {
		'GateRealization': {
			required: ['routed_gates', 'realize_gate'],
			optional: ['name', 'data']
		},
		'Transition': {
			required: ['get_transitions', 'apply', 'cost'],
			optional: ['name', 'data']
		},
		'Architecture': {
			required: [],
			optional: ['name', 'data', 'get_locations']
		},
		'Arch': {
			required: [],
			optional: ['name', 'data', 'get_locations']
		},
		'Step': {
			required: [],
			optional: ['cost', 'data']
		},
		'RouteInfo': {
			required: ['routed_gates', 'realize_gate'],
			optional: []
		},
		'TransitionInfo': {
			required: ['get_transitions', 'apply', 'cost'],
			optional: []
		}
	};

	// Find all blocks and validate their fields
	const blockPattern = /(GateRealization|Transition|Architecture|Arch|Step|RouteInfo|TransitionInfo|ArchInfo|StateInfo)\s*[\[:]([^\]]*?)\]/gs;
	let match;

	while ((match = blockPattern.exec(text)) !== null) {
		const blockType = match[1];
		const blockContent = match[2];
		const blockStart = match.index;
		const requirements = blockRequirements[blockType];

		if (requirements) {
			const missingFields = requirements.required.filter(field => {
				const fieldPattern = new RegExp(`\\b${field}\\s*=`, 'i');
				return !fieldPattern.test(blockContent);
			});

			if (missingFields.length > 0) {
				const blockNameEnd = blockStart + blockType.length;
				diagnostics.push({
					severity: DiagnosticSeverity.Error,
					range: {
						start: textDocument.positionAt(blockStart),
						end: textDocument.positionAt(blockNameEnd)
					},
					message: `${blockType} block is missing required field(s): ${missingFields.join(', ')}`,
					source: 'qmrl-linter'
				});
			}
		}
	}

	return diagnostics;
}

function validateSyntax(text: string, textDocument: TextDocument): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];

	// Check for common syntax errors

	// 1. Check for missing equals signs in field declarations
	const lines = text.split('\n');
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();

		// Skip comments, empty lines, and embedded Rust code
		if (line.startsWith('//') || line.length === 0 || line.includes('{{') || line.includes('}}')) {
			continue;
		}

		// Check for common field names without equals sign
		const fieldNames = ['routed_gates', 'name', 'data', 'realize_gate', 'get_transitions',
							'apply', 'cost', 'get_locations'];

		for (const fieldName of fieldNames) {
			const pattern = new RegExp(`^\\s*${fieldName}(?!\\s*=)\\s+`, 'i');
			if (pattern.test(line)) {
				const lineStart = text.split('\n').slice(0, i).join('\n').length + (i > 0 ? 1 : 0);
				const fieldStart = lineStart + line.indexOf(fieldName);

				diagnostics.push({
					severity: DiagnosticSeverity.Error,
					range: {
						start: textDocument.positionAt(fieldStart),
						end: textDocument.positionAt(fieldStart + fieldName.length)
					},
					message: `Missing '=' after field name '${fieldName}'`,
					source: 'qmrl-linter'
				});
			}
		}
	}

	// 2. Check for type annotation syntax in data fields
	const dataPattern = /data\s*=\s*\(([^)]+)\)/g;
	let match;

	while ((match = dataPattern.exec(text)) !== null) {
		const dataContent = match[1];
		const params = dataContent.split(',');

		for (const param of params) {
			const trimmed = param.trim();
			if (trimmed && !trimmed.includes(':')) {
				const paramStart = match.index + match[0].indexOf(trimmed);
				diagnostics.push({
					severity: DiagnosticSeverity.Warning,
					range: {
						start: textDocument.positionAt(paramStart),
						end: textDocument.positionAt(paramStart + trimmed.length)
					},
					message: `Data field parameter '${trimmed}' should include type annotation (e.g., '${trimmed} : Type')`,
					source: 'qmrl-linter'
				});
			}
		}
	}

	return diagnostics;
}

connection.onDidChangeWatchedFiles(_change => {
	// Monitored files have change in VSCode
	connection.console.log('We received a file change event');
});

// This handler provides the initial list of the completion items.
connection.onCompletion(
	(textDocumentPosition: TextDocumentPositionParams): CompletionItem[] => {
		const document = documents.get(textDocumentPosition.textDocument.uri);

		// Provide QMRL-specific completions for .qmrl files
		if (document && document.uri.endsWith('.qmrl')) {
			return [
				{
					label: 'GateRealization',
					kind: CompletionItemKind.Keyword,
					data: 1,
					detail: 'QMRL Block',
					documentation: 'Defines how quantum gates are realized on the architecture'
				},
				{
					label: 'Transition',
					kind: CompletionItemKind.Keyword,
					data: 2,
					detail: 'QMRL Block',
					documentation: 'Defines state transitions in the quantum system'
				},
				{
					label: 'Architecture',
					kind: CompletionItemKind.Keyword,
					data: 3,
					detail: 'QMRL Block',
					documentation: 'Defines the quantum architecture structure'
				},
				{
					label: 'Step',
					kind: CompletionItemKind.Keyword,
					data: 4,
					detail: 'QMRL Block',
					documentation: 'Defines step-level properties and costs'
				},
				{
					label: 'RouteInfo',
					kind: CompletionItemKind.Keyword,
					data: 5,
					detail: 'QMRL Block',
					documentation: 'Defines routing information for quantum gates'
				},
				{
					label: 'TransitionInfo',
					kind: CompletionItemKind.Keyword,
					data: 6,
					detail: 'QMRL Block',
					documentation: 'Defines transition information'
				},
				{
					label: 'routed_gates',
					kind: CompletionItemKind.Property,
					data: 7,
					detail: 'Required field',
					documentation: 'Specifies which gates are routed (e.g., CX, T)'
				},
				{
					label: 'realize_gate',
					kind: CompletionItemKind.Property,
					data: 8,
					detail: 'Required field',
					documentation: 'Logic for realizing gates on the architecture'
				},
				{
					label: 'get_transitions',
					kind: CompletionItemKind.Property,
					data: 9,
					detail: 'Required field',
					documentation: 'Returns available transitions'
				},
				{
					label: 'apply',
					kind: CompletionItemKind.Property,
					data: 10,
					detail: 'Required field',
					documentation: 'Applies the transition to the state'
				},
				{
					label: 'cost',
					kind: CompletionItemKind.Property,
					data: 11,
					detail: 'Required field',
					documentation: 'Cost associated with this operation'
				}
			];
		}

		// Default completions for other files
		return [
			{
				label: 'TypeScript',
				kind: CompletionItemKind.Text,
				data: 100
			},
			{
				label: 'JavaScript',
				kind: CompletionItemKind.Text,
				data: 101
			}
		];
	}
);

// This handler resolves additional information for the item selected in
// the completion list.
connection.onCompletionResolve(
	(item: CompletionItem): CompletionItem => {
		// QMRL completions already have detail and documentation
		if (item.data && item.data < 100) {
			return item;
		}

		// Legacy completions
		if (item.data === 100) {
			item.detail = 'TypeScript details';
			item.documentation = 'TypeScript documentation';
		} else if (item.data === 101) {
			item.detail = 'JavaScript details';
			item.documentation = 'JavaScript documentation';
		}
		return item;
	}
);

// Make the text document manager listen on the connection
// for open, change and close text document events 
documents.listen(connection); 

// Listen on the connection
connection.listen();

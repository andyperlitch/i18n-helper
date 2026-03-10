import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

// Matches strings like "common.settings", "pages.login.title" — no spaces,
// valid identifier segments separated by dots, at least one dot.
const I18N_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getEnJsonPath(): string | undefined {
  const config = vscode.workspace.getConfiguration('i18nHelper');
  const messagesPath = config.get<string>('messagesPath');

  if (!messagesPath) {
    vscode.window.showErrorMessage(
      'i18n Helper: messagesPath is not configured. Set i18nHelper.messagesPath in your workspace settings.'
    );
    return undefined;
  }

  if (path.isAbsolute(messagesPath)) {
    return messagesPath;
  }

  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    vscode.window.showErrorMessage('i18n Helper: No workspace folder open.');
    return undefined;
  }

  return path.join(folders[0].uri.fsPath, messagesPath);
}

/**
 * Given a document and a cursor position, return the i18n key (if any) that
 * the cursor is inside, along with the range covering the full quoted string.
 */
function getI18nKeyAtPosition(
  document: vscode.TextDocument,
  position: vscode.Position
): { key: string; range: vscode.Range } | null {
  const line = document.lineAt(position.line).text;
  const col = position.character;

  // Walk backwards from cursor to find an opening quote.
  let start = -1;
  let quoteChar = '';
  for (let i = col; i >= 0; i--) {
    const ch = line[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      start = i;
      quoteChar = ch;
      break;
    }
    // Give up if we hit something that can't appear inside a key
    if (/[\s;,()\[\]{}=]/.test(ch)) {
      break;
    }
  }

  if (start === -1) return null;

  // Walk forwards from the character after the opening quote to find closing quote.
  let end = -1;
  for (let i = start + 1; i < line.length; i++) {
    if (line[i] === quoteChar) {
      end = i;
      break;
    }
  }

  if (end === -1) return null;

  const content = line.slice(start + 1, end);

  if (I18N_KEY_PATTERN.test(content)) {
    return {
      key: content,
      range: new vscode.Range(
        new vscode.Position(position.line, start),
        new vscode.Position(position.line, end + 1)
      ),
    };
  }

  return null;
}

/**
 * Parse the JSON, verify the key path exists, and return its line/column
 * position in the raw text. Returns null if the key doesn't exist.
 *
 * Strategy: for each segment in the key path, scan forward from the last
 * found position for a line that contains `"<segment>":`. Because JSON object
 * keys are unique within an object and we advance the search start after each
 * match, this reliably handles nested structures.
 */
function findKeyPosition(content: string, keyPath: string[]): vscode.Position | null {
  // Verify via parse first
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }

  let current: unknown = data;
  for (const k of keyPath) {
    if (typeof current !== 'object' || current === null || !(k in (current as Record<string, unknown>))) {
      return null;
    }
    current = (current as Record<string, unknown>)[k];
  }

  // Key exists — find its position in the raw text.
  const lines = content.split('\n');
  let searchFromLine = 0;

  for (let depth = 0; depth < keyPath.length; depth++) {
    const key = keyPath[depth];
    const pattern = new RegExp(`"${escapeRegex(key)}"\\s*:`);

    for (let i = searchFromLine; i < lines.length; i++) {
      if (pattern.test(lines[i])) {
        if (depth === keyPath.length - 1) {
          const col = lines[i].indexOf(`"${key}"`);
          return new vscode.Position(i, Math.max(0, col));
        }
        searchFromLine = i + 1;
        break;
      }
    }
  }

  return null;
}

/**
 * Add a new nested key to the JSON file, creating intermediate objects as
 * needed. Preserves the file's existing indentation style.
 */
async function addKeyToJson(jsonPath: string, keyPath: string[], value: string): Promise<void> {
  const content = fs.readFileSync(jsonPath, 'utf-8');

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(content) as Record<string, unknown>;
  } catch {
    throw new Error('Failed to parse the messages JSON file.');
  }

  // Check for accidental overwrite
  let check: unknown = data;
  let alreadyExists = true;
  for (const k of keyPath) {
    if (typeof check !== 'object' || check === null || !(k in (check as Record<string, unknown>))) {
      alreadyExists = false;
      break;
    }
    check = (check as Record<string, unknown>)[k];
  }
  if (alreadyExists) {
    throw new Error(`Key "${keyPath.join('.')}" already exists.`);
  }

  // Navigate / create nested objects
  let current = data;
  for (let i = 0; i < keyPath.length - 1; i++) {
    const k = keyPath[i];
    if (typeof current[k] !== 'object' || current[k] === null) {
      current[k] = {};
    }
    current = current[k] as Record<string, unknown>;
  }
  current[keyPath[keyPath.length - 1]] = value;

  // Detect indentation from file (default 2 spaces)
  const indentMatch = content.match(/\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : '  ';

  fs.writeFileSync(jsonPath, JSON.stringify(data, null, indent) + '\n', 'utf-8');
}

/**
 * Recursively sort all keys in a plain object alphabetically.
 */
function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (typeof value === 'object' && value !== null) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortObjectKeys((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function activate(context: vscode.ExtensionContext): void {
  const provider: vscode.DefinitionProvider = {
    async provideDefinition(document, position) {
      const hit = getI18nKeyAtPosition(document, position);
      if (!hit) return null;

      const { key } = hit;
      const enJsonPath = getEnJsonPath();
      if (!enJsonPath) return null;

      if (!fs.existsSync(enJsonPath)) {
        vscode.window.showErrorMessage(`i18n Helper: File not found: ${enJsonPath}`);
        return null;
      }

      const content = fs.readFileSync(enJsonPath, 'utf-8');
      const keyPath = key.split('.');
      const keyPosition = findKeyPosition(content, keyPath);

      if (keyPosition) {
        // Key found — return its location so VS Code navigates there on cmd+click.
        return new vscode.Location(vscode.Uri.file(enJsonPath), keyPosition);
      }

      // Key not found — offer to add it.
      const action = await vscode.window.showInformationMessage(
        `"${key}" not found in en.json`,
        'Add Key',
        'Cancel'
      );

      if (action !== 'Add Key') return null;

      const value = await vscode.window.showInputBox({
        prompt: `English translation for "${key}"`,
        placeHolder: 'e.g. My New Feature',
        validateInput: (v) => (v.trim() === '' ? 'Value cannot be empty' : null),
      });

      if (value === undefined || value.trim() === '') return null;

      try {
        await addKeyToJson(enJsonPath, keyPath, value.trim());

        // Open en.json and navigate to the newly added key.
        const newContent = fs.readFileSync(enJsonPath, 'utf-8');
        const newPosition = findKeyPosition(newContent, keyPath);

        const doc = await vscode.workspace.openTextDocument(enJsonPath);
        const editor = await vscode.window.showTextDocument(doc);

        if (newPosition) {
          editor.selection = new vscode.Selection(newPosition, newPosition);
          editor.revealRange(
            new vscode.Range(newPosition, newPosition),
            vscode.TextEditorRevealType.InCenter
          );
        }

        vscode.window.showInformationMessage(`Added "${key}" to en.json`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`i18n Helper: ${msg}`);
      }

      return null;
    },
  };

  const selector: vscode.DocumentSelector = [
    { language: 'typescript' },
    { language: 'typescriptreact' },
    { language: 'javascript' },
    { language: 'javascriptreact' },
  ];

  context.subscriptions.push(vscode.languages.registerDefinitionProvider(selector, provider));

  const sortCommand = vscode.commands.registerCommand('i18nHelper.sortMessages', async () => {
    const jsonPath = getEnJsonPath();
    if (!jsonPath) return;

    if (!fs.existsSync(jsonPath)) {
      vscode.window.showErrorMessage(`i18n Helper: File not found: ${jsonPath}`);
      return;
    }

    const content = fs.readFileSync(jsonPath, 'utf-8');

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      vscode.window.showErrorMessage('i18n Helper: Failed to parse messages JSON file.');
      return;
    }

    const indentMatch = content.match(/\n([ \t]+)"/);
    const indent = indentMatch ? indentMatch[1] : '  ';

    const sorted = sortObjectKeys(data);
    fs.writeFileSync(jsonPath, JSON.stringify(sorted, null, indent) + '\n', 'utf-8');

    vscode.window.showInformationMessage('i18n Helper: Messages file sorted.');
  });

  context.subscriptions.push(sortCommand);
}

export function deactivate(): void {}

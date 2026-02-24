# i18n Helper

A VS Code / Cursor extension for navigating and adding i18n translation keys.

## How it works

The extension watches for `cmd+click` on quoted strings in TypeScript and JavaScript files. It recognises a string as an i18n key if it:

- contains only valid identifier characters (`a-z`, `A-Z`, `0-9`, `_`)
- has at least one dot (e.g. `common.save`, `pages.login.title`)
- has no spaces

When you `cmd+click` such a string, one of two things happens:

### Key exists

The extension opens `en.json` and moves the cursor directly to that key's line. For a nested key like `components.gigViewButton.copyButton`, it navigates through each level of nesting to land on the innermost key.

### Key does not exist

A prompt appears:

```
"pages.newPage.title" not found in en.json   [Add Key]  [Cancel]
```

If you click **Add Key**, you're asked to enter the English translation value. The key is then inserted into `en.json` — creating any missing parent objects along the way — and the file opens with the cursor on the new entry.

> **Note:** when a key is added, the file is re-serialised via `JSON.stringify`. Key ordering within each object is preserved (V8 maintains insertion order for string keys), but the indentation style is detected from the existing file and matched.

## Setup

1. Clone / open this folder in VS Code or Cursor.

2. Install dependencies and compile:

   ```bash
   npm install
   npm run compile
   ```

3. Press **F5** to launch the Extension Development Host — a second editor window opens with the extension active.

4. In that window, open your project and point the extension at your messages file (see [Configuration](#configuration) below).

## Configuration

All settings live under the `i18nHelper` namespace and can be set in your workspace's `.vscode/settings.json`.

### `i18nHelper.messagesPath`

| | |
|---|---|
| **Type** | `string` |
| **Default** | `packages/shared-frontend/src/i18n/messages/en.json` |

Path to the source English messages JSON file. Can be:

- **Relative** — resolved from the workspace root (i.e. the folder you opened in VS Code)
- **Absolute** — used as-is

Example workspace settings file:

```json
{
  "i18nHelper.messagesPath": "packages/shared-frontend/src/i18n/messages/en.json"
}
```

## Development

```bash
npm run watch   # recompile on every save
```

Then press **F5** to open (or reload) the Extension Development Host. Changes take effect after the TypeScript recompiles — no need to restart the host if you're using `watch` mode, just reload the window (`cmd+shift+P` → *Developer: Reload Window*).

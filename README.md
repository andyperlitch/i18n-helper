# i18n Helper

A VS Code / Cursor extension for working with i18n translation keys.

## Features

**`cmd+click` on any i18n-style string** (no spaces, valid identifier characters, at least one dot):

- **Key exists** → jumps directly to that key in `en.json`
- **Key missing** → prompts for a translation value and adds the key to `en.json`, then jumps to it

## Setup

1. Install dependencies and compile:

   ```bash
   npm install
   npm run compile
   ```

2. Open this folder in VS Code and press **F5** to launch the Extension Development Host, or install the `.vsix` if you've packaged it.

3. Configure the path to your messages file in your workspace settings (`.vscode/settings.json`):

   ```json
   {
     "i18nHelper.messagesPath": "packages/shared-frontend/src/i18n/messages/en.json"
   }
   ```

   The path is relative to the workspace root. An absolute path also works.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `i18nHelper.messagesPath` | `packages/shared-frontend/src/i18n/messages/en.json` | Path to the source messages JSON file |

## Development

```bash
npm run watch   # recompile on save
```

Then press **F5** in VS Code to open the Extension Development Host with hot-reload.

# Book Reader

An installable EPUB reader that reads aloud with the Kokoro voice, on the phone itself. No server and no API key.

## Put it on GitHub Pages
1. Create a new public repository, for example `book-reader`.
2. Choose **Add file > Upload files**, drag in every file from this folder (not the folder itself), then **Commit changes**.
3. Open **Settings > Pages**, set the source to **Deploy from a branch**, branch `main`, folder `/ (root)`, then **Save**.
4. After a minute or two the app is at `https://YOUR-NAME.github.io/book-reader/`.

## Updating
App files refresh in the background: open the app twice after uploading a change. If you replace `kokoro.web.js` or an `ort-wasm` file, also change `book-reader-v1` in `sw.js` to `book-reader-v2`.

## Files
- `index.html`, `app.js`: the reader. The citation rules are in `app.js`, under "what a narrator would leave out".
- `worker.js`: makes the speech with Kokoro.
- `sw.js`, `manifest.webmanifest`, icons: installing and offline use.
- `kokoro.web.js` (kokoro-js 1.2.1), `ort-wasm-*` (Transformers.js 3.5.1), `jszip.min.js` (3.10.1): libraries.

The voice model is downloaded once from huggingface.co (onnx-community/Kokoro-82M-v1.0-ONNX, Apache 2.0). kokoro-js includes a phonemizer based on eSpeak NG, which is GPL-3.0.

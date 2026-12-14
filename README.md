# PDF Desk

Fill Thai and English PDF forms in your browser. Open an existing PDF, fill its
text and checkbox fields, or add text directly on the page. **Save PDF** downloads
a flattened copy with searchable Thai and English text. **Print** opens that
copy in the browser’s PDF viewer. The page background is rendered at up to
216 DPI on export. The app processes files and form values in memory on your device.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

## GitHub Pages

In **Settings → Pages**, set **Source** to **GitHub Actions**. Push to `main`
or run **Deploy PDF Desk to GitHub Pages** from the Actions tab. The app will be
served at <https://bankbab1.github.io/chokpdf/>. If you rename the repository,
update the base path in `vite.config.ts`.

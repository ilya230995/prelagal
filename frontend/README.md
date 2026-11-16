# Prelegal – Mutual NDA creator (PL-3)

Next.js app that lets a user fill in the key terms of a Common Paper Mutual NDA, see the completed
agreement update live, and download it as a PDF.

- The standard terms are read at build time from `../templates/Mutual-NDA.md` (single source of truth).
- `lib/nda.ts` turns form values into document blocks; the HTML preview and the PDF export both render those blocks.
- `lib/pdf.ts` generates the PDF client-side with jsPDF.

```bash
npm install
npm run dev     # http://localhost:3000
npm run build
```

Template licensed under CC BY 4.0 (see `../templates/LICENSE.txt`).

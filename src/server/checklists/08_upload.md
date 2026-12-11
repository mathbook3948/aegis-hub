# File upload

Find every upload endpoint and judge how dangerous an upload there would be.

- Find upload endpoints from the pages, forms and API descriptions, and record each one as a fact with the field name it takes.
- Read the page scripts for extension or type checks, and record which ones run only in the browser.
- When the target settings do not allow write methods, stop at recording the upload surface and its client-side checks as facts.
- When the target settings allow write methods, upload one small harmless file, a text file with a marker line, fetch the URL the response names or the obvious storage path, and see whether it is served, whether the stored name keeps its extension, and whether an HTML or SVG file would be served from the same place with the content type the page declares for it.
- A finding needs the server response that shows the upload was stored or is served, not only the form that accepts files.

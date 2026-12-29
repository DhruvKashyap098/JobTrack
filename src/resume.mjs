async function pdfText(data) {
  const [pdf, worker] = await Promise.all([
    import("pdfjs-dist/build/pdf.mjs"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({
    data,
    isEvalSupported: false,
    useWorkerFetch: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 20) throw Error("pages");
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => (item.str || "") + (item.hasEOL ? "\n" : " "))
        .join("")
        .trim();
      pages.push(text);
      page.cleanup();
    }
    return pages.join("\n\n");
  } finally {
    await task.destroy();
  }
}
async function docxText(data) {
  const { unzipSync } = await import("fflate");
  const part = unzipSync(data, {
    filter: (entry) =>
      entry.name === "word/document.xml" && entry.originalSize < 4000000,
  })["word/document.xml"];
  if (!part || part.length > 4000000) throw Error();
  const xml = new TextDecoder().decode(part);
  if (/<!DOCTYPE/i.test(xml)) throw Error();
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw Error();
  return Array.from(doc.getElementsByTagNameNS("*", "p"), (p) =>
    Array.from(p.getElementsByTagNameNS("*", "t"), (t) => t.textContent).join(
      "",
    ),
  ).join("\n");
}
export async function readResume(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (!["pdf", "txt", "docx"].includes(ext))
    throw Error("Choose PDF, DOCX or plain text, or paste your résumé below.");
  if (file.size > 5 * 1024 * 1024)
    throw Error("Choose a file under 5 MB or paste your text below.");
  let text;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    text = (
      ext === "pdf"
        ? await pdfText(data)
        : ext === "docx"
          ? await docxText(data)
          : new TextDecoder("utf-8", { fatal: true }).decode(data)
    ).trim();
    if (!/[\p{L}\p{N}]/u.test(text) || text.includes("\0")) throw Error();
  } catch {
    throw Error(
      ext === "pdf"
        ? "No readable PDF text. For scans, use OCR first. For locked files, export a text PDF (up to 20 pages) or paste text below."
        : "Could not read this file. Export as UTF-8 text or paste below.",
    );
  }
  if (text.length > 70000)
    throw Error(
      "Résumé exceeds 70,000 characters. Paste a shorter version below.",
    );
  return text;
}

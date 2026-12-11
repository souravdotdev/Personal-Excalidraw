// Stands in for the editor's font subsetting chunk (see vite.config.ts), which
// calls eval and so breaks the content security policy. Exported SVGs embed
// whole fonts instead, which makes them bigger.

export const Commands = { Subset: "SUBSET" };

export const toBase64 = (buffer) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(new Blob([buffer], { type: "font/woff2" }));
  });

export const subsetToBase64 = (buffer) => toBase64(buffer);

export const subsetToBinary = async (buffer) => buffer;

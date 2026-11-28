"use client";
import { useState } from "react";

// Phone photos are often 5 to 12 MB, or HEIC, which the site can't take (uploads must stay under
// 4.5 MB to reach the server at all). Big or unusual pictures are shrunk to a JPEG in the browser
// before the form is sent.
const KEEP_AS_IS = 3 * 1024 * 1024;
const MAX_SIDE = 2000;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp"];

async function shrink(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; // transparent PNGs get a white background, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", quality));
      if (blob && blob.size <= KEEP_AS_IS) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
    }
    throw new Error("still too big");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function FlyerPicker() {
  const [note, setNote] = useState<string | null>(null);
  return (
    <label>Flyer picture
      <input
        name="image" type="file" accept="image/*" required
        onChange={async (e) => {
          const input = e.currentTarget;
          const file = input.files?.[0];
          setNote(null);
          if (!file || (file.size <= KEEP_AS_IS && OK_TYPES.includes(file.type))) return;
          setNote("Making the picture smaller for the website…");
          try {
            const small = await shrink(file);
            const dt = new DataTransfer();
            dt.items.add(small);
            input.files = dt.files;
            setNote(`Ready: shrunk from ${(file.size / 1048576).toFixed(1)} MB to ${(small.size / 1048576).toFixed(1)} MB.`);
          } catch {
            input.value = "";
            setNote("That picture couldn't be read here. Save it as a JPEG or PNG (a screenshot works) and choose it again.");
          }
        }}
      />
      {note && <span className="muted small" style={{ fontWeight: 400 }} role="status">{note}</span>}
    </label>
  );
}

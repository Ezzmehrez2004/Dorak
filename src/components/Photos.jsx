import { useRef, useState } from "react";
import { API_URL } from "../config.js";
import { useLang } from "../i18n/LangContext.jsx";

export const photoUrl = (id) => `${API_URL}/api/photos/${id}`;

// A barber's work: a strip to swipe, and any one of them full size.
export default function Photos({ ids, name }) {
  const { t } = useLang();
  const [open, setOpen] = useState(0);
  const box = useRef(null);
  if (!ids.length) return null;
  const alt = (i) => t("photoAlt", { name, n: i + 1 });
  return (
    <section aria-labelledby="photos-h">
      <h2 id="photos-h" className="dk-h2">{t("photosTitle")}</h2>
      <ul className="dk-photos">
        {ids.map((id, i) => (
          <li key={id}>
            <button type="button" onClick={() => { setOpen(i); box.current.showModal(); }}>
              <img src={photoUrl(id)} alt={alt(i)} loading="lazy" />
            </button>
          </li>
        ))}
      </ul>
      {/* Tapping anywhere closes it. */}
      <dialog ref={box} className="dk-photo" aria-label={alt(open)} onClick={() => box.current.close()}>
        <img src={photoUrl(ids[Math.min(open, ids.length - 1)])} alt={alt(open)} />
        <button type="button" className="btn btn-light">{t("close")}</button>
      </dialog>
    </section>
  );
}

const LONGEST = 1280;
const MAX_BYTES = 560 * 1024;

/*
 * Shrinks a phone photo to something quick to load, and redraws it, which
 * also drops the place and time phones hide inside. Returns base64.
 */
export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, LONGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (blob && blob.size <= MAX_BYTES) {
        return await new Promise((done, fail) => {
          const reader = new FileReader();
          reader.onload = () => done(reader.result.split(",")[1]);
          reader.onerror = fail;
          reader.readAsDataURL(blob);
        });
      }
    }
    throw new Error("too big");
  } finally {
    URL.revokeObjectURL(url);
  }
}

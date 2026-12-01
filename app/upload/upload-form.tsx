"use client";

// The upload form (client component, Req 2).
//
// It collects: an image, a retro filter choice, a caption, and tags, then posts
// everything as multipart/form-data to /api/upload. On success it sends the
// user to the home feed; on failure it shows the server's plain-language error
// and keeps their input so they can retry (nothing partial is saved server-side).

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { RETRO_FILTERS, DEFAULT_FILTER_ID } from "@/lib/filters";

export default function UploadForm() {
  const router = useRouter();

  const [filter, setFilter] = useState<string>(DEFAULT_FILTER_ID);
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setFileName(file?.name ?? null);
    // Revoke any previous object URL to avoid leaking it.
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setError("Please choose an image to upload.");
      return;
    }

    const body = new FormData();
    body.append("image", file);
    body.append("filter", filter);
    body.append("caption", caption);
    body.append("tags", tags);

    setSubmitting(true);
    try {
      const res = await fetch("/api/upload", { method: "POST", body });
      if (res.ok) {
        // Success: go to the feed so the new post is visible.
        router.push("/");
        router.refresh();
        return;
      }
      // Failure: show the server's message; nothing was saved.
      const data = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;
      setError(
        data?.error ?? "Something went wrong and nothing was posted. Please try again.",
      );
    } catch {
      setError(
        "Couldn't reach the server. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={styles.form}>
      {/* Image picker + live preview */}
      <label style={styles.label}>
        Photo
        <input
          ref={fileInputRef}
          type="file"
          name="image"
          accept="image/*"
          onChange={onFileChange}
          required
          style={styles.fileInput}
        />
      </label>

      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="Preview of your photo" style={styles.preview} />
      )}
      {fileName && !preview && (
        <p style={styles.hint}>Selected: {fileName}</p>
      )}

      {/* Retro filter choice */}
      <fieldset style={styles.fieldset}>
        <legend style={styles.legend}>Retro filter</legend>
        <div style={styles.filterRow}>
          {RETRO_FILTERS.map((f) => (
            <label
              key={f.id}
              style={{
                ...styles.filterChip,
                ...(filter === f.id ? styles.filterChipActive : {}),
              }}
            >
              <input
                type="radio"
                name="filter"
                value={f.id}
                checked={filter === f.id}
                onChange={() => setFilter(f.id)}
                style={styles.radio}
              />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>

      {/* Caption */}
      <label style={styles.label}>
        Caption
        <textarea
          name="caption"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Say something about this photo…"
          rows={3}
          style={styles.textarea}
        />
      </label>

      {/* Tags */}
      <label style={styles.label}>
        Tags
        <input
          type="text"
          name="tags"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="sunset, beach, film (comma-separated)"
          style={styles.input}
        />
        <span style={styles.hint}>
          Separate tags with commas. The “#” is optional.
        </span>
      </label>

      {error && (
        <p role="alert" style={styles.error}>
          {error}
        </p>
      )}

      <button type="submit" disabled={submitting} style={styles.button}>
        {submitting ? "Posting…" : "Share photo"}
      </button>
    </form>
  );
}

const styles: Record<string, React.CSSProperties> = {
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "1.25rem",
  },
  label: {
    display: "flex",
    flexDirection: "column",
    gap: "0.4rem",
    fontWeight: 600,
    color: "#333",
  },
  fileInput: {
    fontWeight: 400,
  },
  preview: {
    maxWidth: "100%",
    maxHeight: 360,
    borderRadius: 8,
    border: "1px solid #e5e5e5",
    objectFit: "contain",
    background: "#fff",
  },
  fieldset: {
    border: "1px solid #e5e5e5",
    borderRadius: 8,
    padding: "0.75rem 1rem 1rem",
    margin: 0,
  },
  legend: {
    fontWeight: 600,
    color: "#333",
    padding: "0 0.4rem",
  },
  filterRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.5rem",
  },
  filterChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.4rem",
    border: "1px solid #d0d0d0",
    borderRadius: 999,
    padding: "0.35rem 0.8rem",
    cursor: "pointer",
    fontWeight: 400,
    background: "#fff",
    color: "#333",
  },
  filterChipActive: {
    borderColor: "#8a5a2b",
    background: "#f6ecdf",
    color: "#5a3a18",
    fontWeight: 600,
  },
  radio: {
    margin: 0,
  },
  textarea: {
    fontFamily: "inherit",
    fontSize: "1rem",
    padding: "0.6rem 0.7rem",
    borderRadius: 6,
    border: "1px solid #d0d0d0",
    resize: "vertical",
    fontWeight: 400,
  },
  input: {
    fontFamily: "inherit",
    fontSize: "1rem",
    padding: "0.6rem 0.7rem",
    borderRadius: 6,
    border: "1px solid #d0d0d0",
    fontWeight: 400,
  },
  hint: {
    fontWeight: 400,
    fontSize: "0.85rem",
    color: "#888",
  },
  error: {
    margin: 0,
    padding: "0.7rem 0.9rem",
    borderRadius: 6,
    background: "#fdecea",
    border: "1px solid #f5c6c0",
    color: "#a12d22",
  },
  button: {
    alignSelf: "flex-start",
    fontSize: "1rem",
    fontWeight: 600,
    padding: "0.65rem 1.4rem",
    borderRadius: 999,
    border: "none",
    background: "#8a5a2b",
    color: "#fff",
    cursor: "pointer",
  },
};

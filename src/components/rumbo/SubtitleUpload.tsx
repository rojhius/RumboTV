import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { srtToVtt } from "@/lib/catalog";
export function SubtitleUpload({ onUpload }: { onUpload: (path: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <label className="subtitle-upload">
      O subir un archivo SRT / VTT
      <input
        type="file"
        accept=".srt,.vtt"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (!/\.(srt|vtt)$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
            setMessage("Elige un subtítulo SRT o VTT de hasta 5 MB.");
            return;
          }
          setBusy(true);
          try {
            const text = await file.text();
            const vtt = text.startsWith("WEBVTT") ? text : srtToVtt(text);
            const path = crypto.randomUUID() + ".vtt";
            const { error } = await supabase.storage
              .from("subtitles")
              .upload(path, new Blob([vtt], { type: "text/vtt" }), { contentType: "text/vtt" });
            if (error) throw error;
            onUpload("storage://subtitles/" + path);
            setMessage("Subtítulo subido. Se guardará con el contenido.");
          } catch {
            setMessage("No se ha podido subir el subtítulo. Comprueba tus permisos.");
          } finally {
            setBusy(false);
          }
        }}
      />
      {message && <span role="status">{message}</span>}
    </label>
  );
}

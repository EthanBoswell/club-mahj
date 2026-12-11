import { CLUB_TABLES, KIND_HELP, KIND_LABEL, MAX_REPEAT_WEEKS, type SessionKind } from "@/lib/calendar";
import { PRODUCTS } from "@/lib/payments/catalog";

export type SessionDefaults = {
  kind?: SessionKind; title?: string; date?: string; start?: string; end?: string;
  tables?: number; productId?: string | null; details?: string | null;
};

/** The fields of the admin's add and edit forms. Times are Eastern. */
export default function SessionFields({ d = {}, repeat = false }: { d?: SessionDefaults; repeat?: boolean }) {
  return (
    <>
      <div className="row-2">
        <label>Kind
          <select name="kind" defaultValue={d.kind ?? "open_play"}>
            {(Object.keys(KIND_LABEL) as SessionKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}: {KIND_HELP[k]}</option>)}
          </select>
        </label>
        <label>Title (optional)
          <input name="title" maxLength={80} defaultValue={d.title ?? ""} placeholder="Open play" />
        </label>
      </div>
      <div className="row-2">
        <label>Date
          <input name="date" type="date" required defaultValue={d.date} />
        </label>
        <div className="row-2">
          <label>Starts (Eastern)<input name="start" type="time" required defaultValue={d.start ?? "18:00"} /></label>
          <label>Ends<input name="end" type="time" required defaultValue={d.end ?? "21:00"} /></label>
        </div>
      </div>
      <div className="row-2">
        <label>Tables it uses (lessons always use the lesson table)
          <select name="tables" defaultValue={String(d.tables ?? CLUB_TABLES)}>
            {Array.from({ length: CLUB_TABLES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} of {CLUB_TABLES}</option>)}
          </select>
        </label>
        <label>Paid course (lessons only)
          <select name="productId" defaultValue={d.productId ?? ""}>
            <option value="">None</option>
            {PRODUCTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      </div>
      <label>Details (optional)
        <textarea name="details" maxLength={500} defaultValue={d.details ?? ""} placeholder="Shown on the calendar: who it's for, what to bring…" />
      </label>
      {repeat && (
        <label>Repeat weekly
          <select name="repeatWeeks" defaultValue="1">
            <option value="1">Just once</option>
            {Array.from({ length: MAX_REPEAT_WEEKS - 1 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>For {n} weeks</option>)}
          </select>
        </label>
      )}
    </>
  );
}

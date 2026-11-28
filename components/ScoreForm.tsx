import { GAMES_PER_SESSION, MAX_HAND, MIN_HAND, type GameResult } from "@/lib/ladder";

/**
 * The 4 games of a ladder session. Seats are fixed by the hidden seat_n fields, so "who won" and
 * "who threw it" always mean the same people the player saw. Points are worked out on the server.
 */
export default function ScoreForm({
  action, players, hidden, games, submitLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  players: { userId: string; name: string }[];
  hidden: Record<string, string>;
  games?: GameResult[];
  submitLabel: string;
}) {
  return (
    <form action={action} className="stack">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {players.map((p, i) => <input key={p.userId} type="hidden" name={`seat_${i}`} value={p.userId} />)}
      {Array.from({ length: GAMES_PER_SESSION }, (_, i) => {
        const n = i + 1;
        const g = games?.[i];
        const won = g && !g.wall ? g : null;
        return (
          <fieldset key={n} className="score-game">
            <legend>Game {n}</legend>
            <label>Who won?
              <select name={`winner_${n}`} required defaultValue={g ? (g.wall ? "wall" : String(g.winner)) : ""}>
                <option value="" disabled>Pick one</option>
                {players.map((p, s) => <option key={p.userId} value={s}>{p.name}</option>)}
                <option value="wall">Nobody (wall game)</option>
              </select>
            </label>
            <label>Hand value
              <input name={`value_${n}`} type="number" inputMode="numeric" min={MIN_HAND} max={MAX_HAND} step={5}
                placeholder="25" defaultValue={won ? won.value : undefined} />
            </label>
            <label>Winning tile from
              <select name={`from_${n}`} defaultValue={won ? String(won.from) : ""}>
                <option value="">Pick one</option>
                <option value="self">Self-drawn (from the wall)</option>
                {players.map((p, s) => <option key={p.userId} value={s}>{p.name} threw it</option>)}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" name={`jokerless_${n}`} defaultChecked={!!won?.jokerless} /> Jokerless
            </label>
          </fieldset>
        );
      })}
      <p className="muted small" style={{ margin: 0 }}>
        Leave the value and tile blank for a wall game. The discarder pays double, everyone pays double on a self-drawn hand, and jokerless doubles it all.
      </p>
      <button className="btn btn-primary" type="submit">{submitLabel}</button>
    </form>
  );
}

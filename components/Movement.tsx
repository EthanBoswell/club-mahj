/** ▲ 2, ▼ 1, a dash for no change, or "New" for someone who joined the board this week. */
export default function Movement({ moved }: { moved: number | null }) {
  if (moved === null) return <span className="move move-new" title="New on the board this week">New</span>;
  if (moved > 0) return <span className="move move-up" title={`Up ${moved} since the week began`}>▲ {moved}</span>;
  if (moved < 0) return <span className="move move-down" title={`Down ${-moved} since the week began`}>▼ {-moved}</span>;
  return <span className="move" title="No change since the week began">–</span>;
}

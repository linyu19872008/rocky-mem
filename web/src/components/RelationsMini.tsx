import { FormattedMessage, useIntl } from "react-intl";
import { label } from "../lib/labels";

type Rel = { uid: string; title?: string; relation?: string };
type Ev = Record<string, unknown>;

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const channelColor: Record<string, string> = {
  agent: "#60A5FA",
  file: "#5EEAD4",
  git: "#FBBF24",
  manual: "#A78BFA",
  web: "#F472B6",
  transcript: "#F87171",
};

export function RelationsMini({
  title,
  tags,
  evidence,
  related,
  onTag,
  onRelated,
}: {
  uid: string;
  title: string;
  tags: string[];
  evidence: Ev[];
  related: Rel[];
  onTag?: (tag: string) => void;
  onRelated?: (uid: string) => void;
}) {
  const intl = useIntl();
  const evs = evidence.slice(0, 5);
  const tgs = tags.slice(0, 6);
  const rels = related.slice(0, 2);
  const active = evs.length + tgs.length + rels.length;
  return (
    <div className="relations-mini">
      <svg viewBox="0 0 520 210" role="group" aria-label={intl.formatMessage({ id: "entry.relations.aria" })}>
        <rect x="184" y="82" width="152" height="46" rx="9" className="rel-center" />
        <text x="260" y="103" textAnchor="middle" className="rel-center-title">{short(title, 22)}</text>
        <text x="260" y="117" textAnchor="middle" className="rel-center-sub">{intl.formatMessage({ id: "entry.relations.entry" })}</text>

        {evs.map((ev, i) => {
          const y = 30 + i * 34;
          const ch = String(ev.channel || "agent");
          return (
            <g key={`ev-${i}`}>
              <path d={`M 184 105 C 140 105, 120 ${y}, 96 ${y}`} className="rel-edge" />
              <circle cx="88" cy={y} r="5" fill={channelColor[ch] || "#60A5FA"} />
              <text x="78" y={y + 3} textAnchor="end" className="rel-label">{short(label(intl, "channel", ch), 14)}</text>
            </g>
          );
        })}
        {tgs.map((tag, i) => {
          const y = 26 + i * 29;
          return (
            <g
              key={`tg-${tag}`}
              className={onTag ? "rel-clickable" : undefined}
              role={onTag ? "button" : undefined}
              tabIndex={onTag ? 0 : undefined}
              onClick={() => onTag?.(tag)}
              onKeyDown={(event) => {
                if (onTag && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onTag(tag);
                }
              }}
            >
              <rect x="330" y={y - 12} width="180" height="24" className="rel-hit" />
              <path d={`M 336 105 C 380 105, 404 ${y}, 430 ${y}`} className="rel-edge tag" />
              <text x="438" y={y + 3} className="rel-label tag">#{short(tag, 13)}</text>
            </g>
          );
        })}
        {rels.map((r, i) => {
          const x = 260 + (i === 0 ? -70 : 70);
          return (
            <g
              key={r.uid}
              className={onRelated ? "rel-clickable" : undefined}
              role={onRelated ? "button" : undefined}
              tabIndex={onRelated ? 0 : undefined}
              onClick={() => onRelated?.(r.uid)}
              onKeyDown={(event) => {
                if (onRelated && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onRelated(r.uid);
                }
              }}
            >
              <rect x={x - 70} y="162" width="140" height="46" rx="7" className="rel-hit" />
              <path d={`M 260 128 C 260 160, ${x} 160, ${x} 174`} className="rel-edge conflict" />
              <rect x={x - 62} y="174" width="124" height="26" rx="7" className="rel-conflict" />
              <text x={x} y="191" textAnchor="middle" className="rel-label conflict">{short(r.title || r.uid, 18)}</text>
            </g>
          );
        })}
        {active === 0 ? <text x="260" y="170" textAnchor="middle" className="rel-label">{intl.formatMessage({ id: "entry.relations.empty" })}</text> : null}
      </svg>
      <div className="relations-legend">
        <span><i className="dot ev" /> <FormattedMessage id="entry.relations.evidence" /> {evs.length}</span>
        <span><i className="dot tag" /> <FormattedMessage id="entry.relations.tags" /> {tgs.length}</span>
        <span><i className="dot conflict" /> <FormattedMessage id="entry.relations.conflict" /> {rels.length}</span>
      </div>
    </div>
  );
}

/**
 * C4 explanation card (US-14), after the mock-up's "Explanation" card: tag, heading, text, the code
 * snippet with its file and lines, and Got it. The snippet is the one stored when the card was made,
 * so a changed or deleted file still shows it, with a note (US-23).
 */
import type { CardProps } from "../registry/CardRegistry";
import { BigButton, CardMeta, CodeChangedNote, lineRange, RichText, Tag } from "../card-parts/parts";
import type { ExplanationFields } from "./schema";

export function ExplanationCard({ card, act }: CardProps<ExplanationFields, never>) {
  const { title, text, codeRef, terms } = card.fields;
  const snapshot = card.snapshot;
  const ref = snapshot ?? codeRef;
  const caption = `${ref.filePath}, ${lineRange(ref)}`;
  return (
    <>
      <Tag>Explanation</Tag>
      <CardMeta concept={card.concept} />
      <h3>
        <RichText text={title} />
      </h3>
      <p>
        <RichText text={text} />
      </p>
      {terms.length > 0 ? (
        <dl className="terms">
          {terms.map((term, index) => (
            <div key={index} style={{ display: "contents" }}>
              <dt>{term.term}</dt>
              <dd>{term.definition}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <span className="code-caption">{caption}</span>
      {snapshot !== undefined ? <pre aria-label={caption}>{snapshot.snippet}</pre> : null}
      <CodeChangedNote changed={card.codeChanged} />
      <BigButton onClick={() => act("close")}>Got it</BigButton>
    </>
  );
}

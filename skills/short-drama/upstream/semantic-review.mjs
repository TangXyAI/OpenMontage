// The model-authored verdict is usable only for the exact reviewed artifact.
export function semanticSource(document, context) {
  const { semantic_review: _review, ...source } = document || {};
  return JSON.stringify(context === undefined ? source : {document:source,context});
}

export function semanticVerdict(document, id, context) {
  const review = document?.semantic_review;
  const item = review?.checks?.[id];
  const valid = review?.method === 'llm' && typeof review?.model === 'string' && review.model.trim()
    && review.source === semanticSource(document, context) && typeof item?.ok === 'boolean'
    && typeof item?.detail === 'string' && item.detail.trim();
  return valid ? {ok:item.ok,detail:item.detail} : {ok:null,detail:'待大模型语义评审'};
}

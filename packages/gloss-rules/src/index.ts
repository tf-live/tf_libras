export { normalizeSpeech } from "./normalize";
export { Discourse } from "./senses";
export type { UserGlossary } from "./tf-lexicon";
export {
  ContextTranslator,
  type GlossContext,
  RulesTranslator,
  singular,
  toGloss,
  toGlossPro,
} from "./translator";
export { conjugate, findVerb, isInfinitive, lookupVerb, toSign, type Vocabulary } from "./verbs";

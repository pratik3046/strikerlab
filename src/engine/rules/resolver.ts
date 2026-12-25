import type { GameMode } from '../types';
import { classicCarromRules } from './classicCarrom';
import { freestyleRules } from './freestyle';
import type { RuleEngine } from './types';

/**
 * Factory returning the pure rule engine for the two supported modes.
 */
export function getRuleEngine(mode: GameMode): RuleEngine {
  return mode === 'freestyle' ? freestyleRules : classicCarromRules;
}

import { classicCarromRules } from './classicCarrom';
import { freestyleRules } from './freestyle';
/**
 * Factory returning the pure rule engine for the two supported modes.
 */
export function getRuleEngine(mode) {
    return mode === 'freestyle' ? freestyleRules : classicCarromRules;
}
//# sourceMappingURL=resolver.js.map
import { classicCarromRules } from './classicCarrom';
import { discPoolRules } from './discPool';
import { freestyleRules } from './freestyle';
/**
 * Factory returning the pure rule engine for all supported game modes.
 */
export function getRuleEngine(mode) {
    if (mode === 'freestyle') {
        return freestyleRules;
    }
    if (mode === 'disc-pool') {
        return discPoolRules;
    }
    return classicCarromRules;
}
//# sourceMappingURL=resolver.js.map
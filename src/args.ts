export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === undefined) {
      continue;
    }
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[body] = next;
          i++;
        } else {
          flags[body] = true;
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const short = token.slice(1);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[short] = next;
        i++;
      } else {
        flags[short] = true;
      }
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

export function getBool(flags: Record<string, string | boolean>, ...keys: string[]): boolean {
  for (const key of keys) {
    const val = flags[key];
    if (val === true) return true;
    if (typeof val === 'string') {
      const low = val.toLowerCase();
      if (low === 'true' || low === '1' || low === 'yes') return true;
      if (low === 'false' || low === '0' || low === 'no') return false;
    }
  }
  return false;
}

export function getString(
  flags: Record<string, string | boolean>,
  fallback: string,
  ...keys: string[]
): string {
  for (const key of keys) {
    const val = flags[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return fallback;
}

export function getOptionalString(
  flags: Record<string, string | boolean>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = flags[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

export function getNumber(
  flags: Record<string, string | boolean>,
  fallback: number,
  ...keys: string[]
): number {
  for (const key of keys) {
    const val = flags[key];
    if (typeof val === 'string') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
      throw new Error(`Invalid numeric value for --${key}: "${val}"`);
    }
  }
  return fallback;
}

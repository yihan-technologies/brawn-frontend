import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_TYPES,
  LIMITS,
  LINK_TYPES,
  SCHEMA_VERSION,
  UnsupportedContentTypeError,
  decodeBody,
  encodeBody,
  extractMentions,
  isContentType,
  validateBody,
} from '../src';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8'));

interface BodyCase {
  name: string;
  contentType: string;
  body: unknown;
  valid: boolean;
}

describe('shared body cases', () => {
  const cases = fixture('body_cases.json') as BodyCase[];

  it('has shared fixtures', () => {
    expect(cases.length).toBeGreaterThan(15);
  });

  for (const testCase of cases) {
    it(testCase.name, () => {
      if (testCase.valid) {
        const body = validateBody(testCase.contentType as never, testCase.body);
        const raw = encodeBody(testCase.contentType as never, body as never);
        expect(decodeBody(testCase.contentType as never, raw)).toEqual(body);
      } else {
        expect(() => validateBody(testCase.contentType as never, testCase.body)).toThrow();
      }
    });
  }

  it('rejects a future major content type explicitly', () => {
    expect(() => decodeBody('brawn.message.2' as never, '{}')).toThrow(UnsupportedContentTypeError);
  });
});

describe('contract fixture stays aligned with constants', () => {
  const contract = fixture('contract.json') as {
    packageID: string;
    schemaVersion: number;
    threadObjectType: number;
    threadChildLink: number;
    linkIDs: Record<string, number>;
    contentTypes: Record<string, string>;
    limits: Record<string, number>;
  };

  it('matches IDs, content types and limits', () => {
    expect(contract.packageID).toBe('io.comunitis.brawn');
    expect(contract.schemaVersion).toBe(SCHEMA_VERSION);
    expect(contract.threadObjectType).toBe(3000);
    expect(contract.threadChildLink).toBe(3000);
    expect(contract.linkIDs).toEqual(LINK_TYPES);
    expect(contract.contentTypes).toEqual(CONTENT_TYPES);
    expect(contract.limits.channelTopic).toBe(LIMITS.channelTopic);
    expect(contract.limits.messageText).toBe(LIMITS.messageText);
    expect(isContentType('brawn.message.1')).toBe(true);
    expect(isContentType('brawn.message.2')).toBe(false);
  });
});

describe('mentions', () => {
  it('extracts unique handles in first-seen order', () => {
    expect(extractMentions('Hi @ada, meet @grace. @ada again')).toEqual(['ada', 'grace']);
    expect(extractMentions('email test@example.com is not a mention')).toEqual([]);
    expect(extractMentions('@ada.hop and @grace_hopper')).toEqual(['ada.hop', 'grace_hopper']);
  });
});

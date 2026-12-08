import { describe, expect, it } from 'vitest';
import { pickBrowserVoice } from '../src/lib/voice';

const v = (name: string, lang = 'en-US') => ({ name, lang }) as SpeechSynthesisVoice;

describe('pickBrowserVoice', () => {
  it('prefers a natural female US voice', () => {
    expect(pickBrowserVoice([v('Alex'), v('Daniel', 'en-GB'), v('Samantha'), v('Microsoft Aria Online (Natural) - English (United States)')])?.name).toMatch(/Aria/);
    expect(pickBrowserVoice([v('Fred'), v('Samantha'), v('Google UK English Female', 'en-GB')])?.name).toBe('Samantha');
  });
  it('never picks a known male voice when another US voice exists', () => {
    expect(pickBrowserVoice([v('Microsoft David - English (United States)'), v('Karen')])?.name).toBe('Karen');
  });
  it('returns null with no US English voice', () => {
    expect(pickBrowserVoice([v('Thomas', 'fr-FR')])).toBeNull();
  });
});

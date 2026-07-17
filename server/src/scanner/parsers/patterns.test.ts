import { describe, it, expect } from 'vitest';
import { cleanTitle, stripTechSpecs, stripParenthetical, extractYear, cleanEpisodeTitle } from './patterns.js';

describe('cleanTitle', () => {
  it('removes .mp4 extension', () => {
    expect(cleanTitle('Movie Name.mp4')).toBe('Movie Name');
  });

  it('removes .mkv extension', () => {
    expect(cleanTitle('Movie Name.mkv')).toBe('Movie Name');
  });

  it('removes .avi extension', () => {
    expect(cleanTitle('Movie Name.avi')).toBe('Movie Name');
  });

  it('is case-insensitive for extensions', () => {
    expect(cleanTitle('Movie Name.MKV')).toBe('Movie Name');
  });

  it('replaces dots with spaces', () => {
    expect(cleanTitle('Better.Call.Saul')).toBe('Better Call Saul');
  });

  it('removes bracketed tags', () => {
    expect(cleanTitle('Movie [1080p]')).toBe('Movie');
    expect(cleanTitle('Movie [SEV]')).toBe('Movie');
    expect(cleanTitle('Movie [abc-123]')).toBe('Movie');
  });

  it('removes trailing dash', () => {
    expect(cleanTitle('Movie Name -')).toBe('Movie Name');
  });

  it('normalizes whitespace', () => {
    expect(cleanTitle('Movie   Name   Here')).toBe('Movie Name Here');
  });

  it('handles combined transformations', () => {
    expect(cleanTitle('Better.Call.Saul.S01.1080p.BluRay.mkv')).toBe('Better Call Saul S01 1080p BluRay');
  });
});

describe('stripTechSpecs', () => {
  it('strips resolution and everything after', () => {
    expect(stripTechSpecs('Movie 1080p BluRay x264')).toBe('Movie');
    expect(stripTechSpecs('Movie 2160p HDR')).toBe('Movie');
    expect(stripTechSpecs('Movie 720p')).toBe('Movie');
    expect(stripTechSpecs('Movie 480p WEB')).toBe('Movie');
  });

  it('strips source tags', () => {
    expect(stripTechSpecs('Movie BluRay')).toBe('Movie');
    expect(stripTechSpecs('Movie WEB-DL')).toBe('Movie');
    expect(stripTechSpecs('Movie WEBRip')).toBe('Movie');
    expect(stripTechSpecs('Movie HDTV')).toBe('Movie');
    expect(stripTechSpecs('Movie REMUX')).toBe('Movie');
  });

  it('strips codec tags', () => {
    expect(stripTechSpecs('Movie x264')).toBe('Movie');
    expect(stripTechSpecs('Movie x265')).toBe('Movie');
    expect(stripTechSpecs('Movie HEVC')).toBe('Movie');
    expect(stripTechSpecs('Movie AV1')).toBe('Movie');
    expect(stripTechSpecs('Movie VP9')).toBe('Movie');
    expect(stripTechSpecs('Movie XviD')).toBe('Movie');
  });

  it('strips audio tags', () => {
    expect(stripTechSpecs('Movie DTS')).toBe('Movie');
    expect(stripTechSpecs('Movie AAC')).toBe('Movie');
    expect(stripTechSpecs('Movie DDP5.1')).toBe('Movie');
    expect(stripTechSpecs('Movie Atmos')).toBe('Movie');
    expect(stripTechSpecs('Movie TrueHD')).toBe('Movie');
    expect(stripTechSpecs('Movie FLAC')).toBe('Movie');
    expect(stripTechSpecs('Movie EAC3')).toBe('Movie');
  });

  it('strips platform tags', () => {
    expect(stripTechSpecs('Movie AMZN')).toBe('Movie');
    expect(stripTechSpecs('Movie NF')).toBe('Movie');
    expect(stripTechSpecs('Movie HMAX')).toBe('Movie');
    expect(stripTechSpecs('Movie DSNP')).toBe('Movie');
    expect(stripTechSpecs('Movie PCOK')).toBe('Movie');   // Peacock
    expect(stripTechSpecs('Movie CRAV')).toBe('Movie');   // Crave
    expect(stripTechSpecs('Movie ATVP')).toBe('Movie');   // Apple TV+
    expect(stripTechSpecs('Movie STAN')).toBe('Movie');   // Stan
    expect(stripTechSpecs('Movie HULU')).toBe('Movie');   // Hulu
  });

  it('strips HDR/SDR/10bit', () => {
    expect(stripTechSpecs('Movie HDR')).toBe('Movie');
    expect(stripTechSpecs('Movie 10bit')).toBe('Movie');
  });

  it('strips HDR format variants', () => {
    expect(stripTechSpecs('Movie DV HDR10Plus')).toBe('Movie');
    expect(stripTechSpecs('Movie HDR10+')).toBe('Movie');
    expect(stripTechSpecs('Movie DoVi')).toBe('Movie');
    expect(stripTechSpecs('Movie HLG')).toBe('Movie');
  });

  it('strips edition tags', () => {
    expect(stripTechSpecs('Movie Extended Cut')).toBe('Movie');
    expect(stripTechSpecs('Movie Remastered')).toBe('Movie');
    expect(stripTechSpecs('Movie Directors Cut')).toBe('Movie');
    expect(stripTechSpecs('Movie Unrated')).toBe('Movie');
    expect(stripTechSpecs('Movie IMAX')).toBe('Movie');
  });

  it('strips release group at end', () => {
    expect(stripTechSpecs('Movie Title - FGT')).toBe('Movie Title');
    expect(stripTechSpecs('Movie Title - NTb')).toBe('Movie Title');
  });

  it('strips "Complete" keyword', () => {
    expect(stripTechSpecs('Show Complete Season 1')).toBe('Show Season 1');
  });

  it('leaves clean titles untouched', () => {
    expect(stripTechSpecs('The World at War')).toBe('The World at War');
  });

  it('handles chained specs', () => {
    expect(stripTechSpecs('Movie 1080p BluRay x264 DTS - FGT')).toBe('Movie');
  });
});

describe('stripParenthetical', () => {
  it('removes content in parentheses', () => {
    expect(stripParenthetical('Movie (2008)')).toBe('Movie');
  });

  it('removes multiple parentheticals', () => {
    expect(stripParenthetical('Movie (2008) (1080p)')).toBe('Movie');
  });

  it('preserves surrounding text', () => {
    expect(stripParenthetical('A Knight of the Seven(Nine) Kingdoms')).toBe('A Knight of the Seven Kingdoms');
  });

  it('leaves text without parens untouched', () => {
    expect(stripParenthetical('No Parens Here')).toBe('No Parens Here');
  });
});

describe('extractYear', () => {
  it('extracts year in parentheses', () => {
    expect(extractYear('The World at War (1973)')).toEqual({
      title: 'The World at War',
      year: 1973,
    });
  });

  it('extracts year in square brackets', () => {
    expect(extractYear('My Neighbor Totoro [1988] 1080p')).toEqual({
      title: 'My Neighbor Totoro',
      year: 1988,
    });
  });

  it('extracts year after dots', () => {
    expect(extractYear('Ponyo.2008.BluRay')).toEqual({
      title: 'Ponyo',
      year: 2008,
    });
  });

  it('extracts year after spaces', () => {
    expect(extractYear('Ponyo 2008 BluRay')).toEqual({
      title: 'Ponyo',
      year: 2008,
    });
  });

  it('rejects year outside valid range (1900 to current year + 2)', () => {
    expect(extractYear('Title (1800)')).toEqual({ title: 'Title (1800)' });
    expect(extractYear('Title (2099)')).toEqual({ title: 'Title (2099)' });
  });

  it('returns title only when no year found', () => {
    expect(extractYear('No Year Here')).toEqual({ title: 'No Year Here' });
  });

  it('handles trailing comma after year extraction', () => {
    const result = extractYear('K-Pop Demon Hunters, 2025.1080p');
    expect(result.title).toBe('K-Pop Demon Hunters');
    expect(result.year).toBe(2025);
  });

  it('keeps text after paren year', () => {
    const result = extractYear('Movie (2020) Directors Cut');
    expect(result.title).toBe('Movie Directors Cut');
    expect(result.year).toBe(2020);
  });

  it('prefers parenthesized year over dot year', () => {
    const result = extractYear('Movie (2020) Other.2019.Stuff');
    expect(result.year).toBe(2020);
  });
});

describe('cleanEpisodeTitle', () => {
  it('strips leading dash', () => {
    expect(cleanEpisodeTitle('- Episode Title')).toBe('Episode Title');
  });

  it('strips leading dash with spaces', () => {
    expect(cleanEpisodeTitle('  -  Episode Title')).toBe('Episode Title');
  });

  it('leaves clean titles untouched', () => {
    expect(cleanEpisodeTitle('Episode Title')).toBe('Episode Title');
  });
});

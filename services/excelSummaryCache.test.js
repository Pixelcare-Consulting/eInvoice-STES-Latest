const fs = require('fs');
const os = require('os');
const path = require('path');
const { ExcelSummaryCache } = require('./excelSummaryCache');

describe('ExcelSummaryCache', () => {
  const stats = { size: 10, mtimeMs: 1000 };

  it('reads an unchanged file once and re-reads it when size or time changes', async () => {
    const cache = new ExcelSummaryCache();
    const read = jest.fn(async () => ({ totalAmount: 'MYR 1.00' }));

    await cache.get('a.xls', stats, read);
    expect(await cache.get('a.xls', stats, read)).toEqual({ totalAmount: 'MYR 1.00' });
    expect(read).toHaveBeenCalledTimes(1);

    await cache.get('a.xls', { ...stats, mtimeMs: 2000 }, read);
    await cache.get('a.xls', { size: 11, mtimeMs: 2000 }, read);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('shares one read between overlapping requests and limits concurrency', async () => {
    const cache = new ExcelSummaryCache({ concurrency: 2 });
    let active = 0;
    let peak = 0;
    const read = jest.fn(async () => {
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return {};
    });

    const names = ['a', 'b', 'c', 'd', 'e'];
    await Promise.all([...names, ...names].map(name => cache.get(name, stats, read)));
    expect(read).toHaveBeenCalledTimes(5);
    expect(peak).toBe(2);
  });

  it('does not remember a failed read', async () => {
    const cache = new ExcelSummaryCache({ concurrency: 1 });
    await expect(cache.get('a', stats, async () => { throw new Error('locked'); })).rejects.toThrow('locked');
    expect(await cache.get('a', stats, async () => ({ ok: true }))).toEqual({ ok: true });
  });

  it('survives a restart and ignores a damaged cache file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-summary-'));
    const cacheFile = path.join(dir, 'summary.cache');
    try {
      const first = new ExcelSummaryCache({ cacheFile });
      await first.get('a', stats, async () => ({ totalAmount: null }));
      await first.save();

      const read = jest.fn(async () => ({}));
      expect(await new ExcelSummaryCache({ cacheFile }).get('a', stats, read)).toEqual({ totalAmount: null });
      expect(read).not.toHaveBeenCalled();

      fs.writeFileSync(cacheFile, '{broken');
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      await new ExcelSummaryCache({ cacheFile }).get('a', stats, read);
      warn.mockRestore();
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

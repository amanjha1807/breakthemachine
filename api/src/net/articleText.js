import * as cheerio from 'cheerio';

// Pulls a title, a publication date and the main readable text from a page.
export function extractArticle(html) {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const date =
    $('meta[property="article:published_time"]').attr('content') ??
    $('time[datetime]').first().attr('datetime') ??
    null;

  $('script, style, nav, header, footer, aside, noscript, form').remove();
  const root = $('article').first().length
    ? $('article').first()
    : $('main').first().length
      ? $('main').first()
      : $('body');
  const text = root.text().replace(/\s+/g, ' ').trim();
  return { title, date, text };
}

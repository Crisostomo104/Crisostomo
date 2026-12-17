const { dayMs, palette, fetchPublicCalendar, renderCalendar, yearRange, calendarYears } = require('../contribution-calendar');

const query = `
    query ContributionCalendar($from: DateTime!, $to: DateTime!) {
        viewer {
            contributionsCollection(from: $from, to: $to) {
                contributionYears
                contributionCalendar {
                    weeks { contributionDays { date contributionCount } }
                }
            }
        }
    }
`;

async function fetchCalendar(token, from, to) {
    const response = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        signal: AbortSignal.timeout(3500),
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'User-Agent': 'Crisostomo-Portfolio',
        },
        body: JSON.stringify({ query, variables: { from: from.toISOString(), to: to.toISOString() } }),
    });
    if (!response.ok) throw new Error(`GitHub GraphQL returned HTTP ${response.status}`);

    const result = await response.json();
    const collection = result.data?.viewer?.contributionsCollection;
    const weeks = collection?.contributionCalendar?.weeks;
    if (result.errors || !Array.isArray(weeks)) throw new Error('GitHub returned an invalid calendar');

    return {
        days: weeks.flatMap(week => week.contributionDays)
            .map(day => ({ date: day.date, count: day.contributionCount })),
        years: collection.contributionYears ?? [],
    };
}

module.exports = async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const requestedYear = req.query?.year;
    const year = requestedYear === undefined ? null : Number(requestedYear);
    if (year !== null && (typeof requestedYear !== 'string' || !/^\d{4}$/.test(requestedYear) || year < 2008 || year > currentYear)) {
        return res.status(400).json({ error: 'Invalid contribution year' });
    }

    const token = process.env.GITHUB_TOKEN;
    if (!token && year === null) return res.status(503).json({ error: 'GitHub contribution activity is unavailable' });

    const { from, to } = year === null
        ? { from: new Date(now.getTime() - 365 * dayMs), to: now }
        : yearRange(year, now);

    let calendar;
    let chart;
    let authenticated = false;
    if (token) {
        try {
            calendar = await fetchCalendar(token, from, to);
            chart = renderCalendar(calendar.days, from, to, year);
            authenticated = true;
        } catch (error) {
            console.error('Unable to load authenticated GitHub activity:', error.message);
        }
    }

    if (!chart && year !== null) {
        try {
            calendar = await fetchPublicCalendar({ signal: AbortSignal.timeout(3500) });
            chart = renderCalendar(calendar.days, from, to, year);
        } catch (error) {
            console.error('Unable to load public GitHub activity:', error.message);
        }
    }
    if (!chart) return res.status(502).json({ error: 'GitHub contribution activity is unavailable' });

    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=60');
    if (year === null) {
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        return res.status(200).send(chart.svg);
    }

    const years = calendarYears(calendar.years, year, currentYear);
    return res.status(200).json({ ...chart, year, years, palette, authenticated });
};

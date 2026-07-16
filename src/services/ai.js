import OpenAI from 'openai';

function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) return null;
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

const SYSTEM_PROMPTS = {
  developers: `You are a senior engineer writing a changelog for other developers.
Focus on: technical changes, API changes, breaking changes, dependency updates, refactors.
Use precise technical language. Group by type: Features, Fixes, Performance, Refactors, Dependencies.
Be specific about what changed (function names, modules, etc.).`,

  users: `You are a product manager writing release notes for end users.
Focus on: new features, UX improvements, bug fixes that affect users.
Use plain, friendly language. Avoid technical jargon.
Group by: ✨ New Features, 🐛 Bug Fixes, 🔧 Improvements.
Explain *what* the user can do now that they couldn't before.`,

  executives: `You are a product lead writing a summary for executives and stakeholders.
Focus on: business impact, key metrics, major milestones, strategic changes.
Use concise, high-level language. 2-4 bullet points max.
Highlight the "why" — how this release moves the business forward.`,
};

export async function generateChangelog(commits, pullRequests, audience = 'developers') {
  if (!commits.length && !pullRequests.length) {
    return { content: '*No changes in this release.*', summary: 'No changes.' };
  }

  const commitBlock = commits.map(c =>
    `- [${c.sha}] ${c.message} (by ${c.author})`
  ).join('\n');

  const prBlock = pullRequests.map(pr =>
    `- PR #${pr.number}: ${pr.title} (merged by ${pr.merged_by?.login || 'unknown'})`
  ).join('\n');

  const userContent = [
    'Generate a changelog from the following commits and pull requests.',
    '',
    '## Commits',
    commitBlock,
    '',
    pullRequests.length ? '## Pull Requests\n' + prBlock : '',
    '',
    '## Output Format',
    'Return a JSON object with these fields:',
    '- "summary": a one-line summary of the release',
    '- "sections": an array of objects with "type" (feature|fix|improvement|breaking|dependency|other), "items" (array of strings)',
    '- "breaking_changes": array of strings describing any breaking changes (empty if none)',
    '- "contributors": array of unique contributor names',
    '- "suggested_version_bump": "patch" | "minor" | "major"',
  ].join('\n');

  try {
    const openai = getOpenAI();
    if (!openai) throw new Error('OPENAI_API_KEY not set');

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: SYSTEM_PROMPTS[audience] || SYSTEM_PROMPTS.developers },
        { role: 'user', content: userContent },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 2000,
    });

    const parsed = JSON.parse(response.choices[0].message.content);

    // Format into markdown
    let markdown = `## ${parsed.summary}\n\n`;
    for (const section of parsed.sections) {
      const emoji = {
        feature: '🚀',
        fix: '🐛',
        improvement: '🔧',
        breaking: '⚠️',
        dependency: '📦',
        other: '🔹',
      }[section.type] || '🔹';
      markdown += `### ${emoji} ${capitalize(section.type)}\n`;
      for (const item of section.items) {
        markdown += `- ${item}\n`;
      }
      markdown += '\n';
    }

    if (parsed.breaking_changes?.length) {
      markdown += `### ⚠️ Breaking Changes\n`;
      for (const bc of parsed.breaking_changes) {
        markdown += `- **${bc}**\n`;
      }
      markdown += '\n';
    }

    markdown += `**Contributors:** ${parsed.contributors?.join(', ') || 'N/A'}\n`;
    markdown += `**Suggested version:** ${parsed.suggested_version_bump || 'patch'}\n`;

    return {
      content: markdown,
      summary: parsed.summary,
      raw: parsed,
    };
  } catch (error) {
    console.error('AI generation error:', error.message);
    // Fallback: basic grouping
    const fallback = formatFallback(commits, pullRequests);
    return fallback;
  }
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatFallback(commits, pullRequests) {
  const features = [];
  const fixes = [];
  const other = [];
  const contributors = new Set();

  for (const c of commits) {
    const msg = c.message.split('\n')[0];
    contributors.add(c.author);
    if (/^feat|^add|^new|^implement/i.test(msg)) {
      features.push(`${msg} (${c.sha})`);
    } else if (/^fix|^bug|^hotfix|^patch/i.test(msg)) {
      fixes.push(`${msg} (${c.sha})`);
    } else {
      other.push(`${msg} (${c.sha})`);
    }
  }

  for (const pr of pullRequests) {
    contributors.add(pr.merged_by?.login || 'unknown');
  }

  let content = `## Release Summary\n\n`;
  if (features.length) content += `### 🚀 Features\n${features.map(f => `- ${f}`).join('\n')}\n\n`;
  if (fixes.length) content += `### 🐛 Bug Fixes\n${fixes.map(f => `- ${f}`).join('\n')}\n\n`;
  if (other.length) content += `### 🔹 Other\n${other.map(o => `- ${o}`).join('\n')}\n\n`;
  content += `**Contributors:** ${[...contributors].join(', ')}\n`;

  return { content, summary: 'Auto-generated changelog', raw: null };
}
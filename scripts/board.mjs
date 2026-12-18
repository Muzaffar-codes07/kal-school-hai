// Moves an issue on the project board, and adds it first if it isn't there.
// Usage: node scripts/board.mjs <issue number> "<Todo | In progress | Blocked | In review | Done>"
import { execFileSync } from 'node:child_process';

const REPO = { owner: 'Muzaffar-codes07', name: 'kal-school-hai' };
const [number, wanted] = [Number(process.argv[2]), process.argv[3]];

const graphql = (query, variables) => {
  try {
    const input = JSON.stringify({ query, variables });
    return JSON.parse(execFileSync('gh', ['api', 'graphql', '--input', '-'], { input, encoding: 'utf8', stdio: 'pipe' })).data;
  } catch (error) {
    const message = error.stderr || error.message;
    fail(/scope/i.test(message) ? 'GitHub needs one more permission. Run: gh auth refresh -s project' : message.trim());
  }
};
const fail = (message) => { console.error(message); process.exit(1); };

if (!Number.isInteger(number) || !wanted) fail('Usage: node scripts/board.mjs <issue number> "<status>"');

const { repository } = graphql(`query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) { id title }
    projectsV2(first: 1) { nodes { id field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } } } }
  }
}`, { ...REPO, number });

const [project] = repository.projectsV2.nodes;
if (!project) fail('No project board is linked to this repository, or you have no access to it.');
const option = project.field.options.find(({ name }) => name.toLowerCase() === wanted.toLowerCase());
if (!option) fail(`Choose one of: ${project.field.options.map(({ name }) => name).join(', ')}`);

// Adding an issue that is already on the board returns its existing card.
const { addProjectV2ItemById: { item } } = graphql(`mutation($project: ID!, $issue: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $issue }) { item { id } }
}`, { project: project.id, issue: repository.issue.id });

graphql(`mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
  updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field,
    value: { singleSelectOptionId: $option } }) { projectV2Item { id } }
}`, { project: project.id, item: item.id, field: project.field.id, option: option.id });

console.log(`#${number} ${repository.issue.title}: ${option.name}`);

// Publishing relies on GitHub's own branch protection; the CMS only checks the
// repository merge settings that its Publish and Unpublish actions need.
const blocked = message => Object.assign(new Error(message), { status: 403 });
export async function verifyPublicationPolicy(request, { manual = false } = {}) {
  let repo;
  try { repo = await request(''); }
  catch (error) { throw blocked(`Cannot read repository settings (${error.status || 'network error'}). Publishing is unavailable until GitHub responds.`); }
  const reject = detail => { throw blocked(`Publishing is unavailable: ${detail}. Ask a maintainer to update the repository's pull request settings.`); };
  if (repo.allow_squash_merge !== true) reject('squash merging must be enabled');
  if (!manual && repo.allow_auto_merge !== true) reject('auto-merge must be enabled');
  if (!manual && repo.delete_branch_on_merge !== true) reject('"Automatically delete head branches" must be on, so each page\'s draft branch is removed after publishing');
}

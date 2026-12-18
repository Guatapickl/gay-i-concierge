import { expect, it } from 'vitest';
import { profileSavePayload } from '@/lib/profileSave';

const member = {
  userId: 'kit', fullName: '  Kit ', betaOptIn: true, email: 'kit@example.test',
  updatedAt: new Date().toISOString(), workingOn: 'Zine\nLayout', tools: 'Krita', links: 'https://example.test/',
};

it('merges the plain fields without writing old fields, prompt state or join time', () => {
  const fields = profileSavePayload(member);
  expect(Object.keys(fields).sort()).toEqual([
    'beta_opt_in', 'email', 'full_name', 'id', 'links', 'tools', 'updated_at', 'working_on',
  ]);
  expect(fields).toMatchObject({
    full_name: 'Kit', beta_opt_in: true, working_on: member.workingOn, tools: member.tools, links: member.links,
  });
});

it('lets members clear individual fields', () => {
  expect(profileSavePayload({ ...member, links: '' })).toMatchObject({ links: '', tools: member.tools });
});

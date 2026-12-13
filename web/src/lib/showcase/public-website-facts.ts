import { getKnowledge } from '@/lib/data';

const publicWebsitePrefix = /^public website:\s*/i;

/** Only send tenant knowledge explicitly marked for use in the public demo. */
export async function getProspectWebsiteFacts(workspaceId: string): Promise<string[]> {
  const knowledge = await getKnowledge(workspaceId);
  return knowledge
    .filter((item) => item.enabled && item.id.startsWith('k_item_') && publicWebsitePrefix.test(item.title) && item.content.trim())
    .slice(0, 6)
    .map((item) => {
      const label = item.title.replace(publicWebsitePrefix, '').trim();
      return (label ? `${label}: ${item.content.trim()}` : item.content.trim()).slice(0, 220);
    });
}

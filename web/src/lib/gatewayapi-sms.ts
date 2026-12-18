export async function submitGatewaySms(token: string, sender: string, recipient: string, message: string) {
  if (!token || !/^[a-z0-9]{1,11}$|^[1-9]\d{6,14}$/i.test(sender) || !/^\+[1-9]\d{6,14}$/.test(recipient)) {
    throw new Error('GatewayAPI requires a token, sender ID and E.164 recipient.');
  }
  const response = await fetch('https://messaging.gatewayapi.com/mobile/single', {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender, message, recipient: Number(recipient.slice(1)) }),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GatewayAPI returned HTTP ${response.status}.`);
  const data = await response.json() as { msg_id?: unknown };
  if (typeof data?.msg_id !== 'string' || !data.msg_id.trim()) {
    throw new Error('GatewayAPI response did not contain a message ID. Check the dashboard before retrying.');
  }
  return data.msg_id;
}

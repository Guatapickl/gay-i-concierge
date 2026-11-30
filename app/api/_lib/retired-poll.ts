/** Previously issued organizer links and scheduled callbacks must never replay a retired workflow. */
export const retiredPoll: (req: Request) => Response = () => {
  return Response.json({ error: 'Ranked date polls and weekend questionnaires have been retired.' }, { status: 410 });
};

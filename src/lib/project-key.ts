/** What is left of a typed project key: at most six capital letters. */
export const cleanProjectKey = (typed: string) => typed.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);

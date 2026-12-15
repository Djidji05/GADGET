/**
 * Helper de validation des réponses API.
 * Aucune donnée mock/fictive n'est exposée en production.
 */
export const isValidApiResponse = (data: unknown): boolean => {
  if (!data || typeof data !== 'object') return false
  return true
}

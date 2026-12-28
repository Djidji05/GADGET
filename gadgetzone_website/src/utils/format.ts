/**
 * Utility functions for formatting values
 */

/**
 * Format number with space thousands separator (e.g., 1000 -> "1 000", 25500 -> "25 500")
 */
export function formatNumberWithSpaces(amount: number | string | null | undefined, decimals = 0): string {
  const num = typeof amount === 'number' ? amount : parseFloat(String(amount ?? 0))
  if (!Number.isFinite(num)) return decimals > 0 ? `0.${'0'.repeat(decimals)}` : '0'
  const fixed = decimals > 0 ? num.toFixed(decimals) : Math.round(num).toString()
  const parts = fixed.split('.')
  parts[0] = (parts[0] || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return parts.length > 1 ? `${parts[0]}.${parts[1]}` : parts[0]
}

/**
 * Format currency amount with space thousands separator (e.g., "1 000 HTG" or "1 000 G")
 */
export function formatCurrency(amount: number | string, currency = 'HTG', decimals = 0): string {
  return `${formatNumberWithSpaces(amount, decimals)} ${currency}`
}

/**
 * Format date
 */
export function formatDate(date: string | Date, locale = 'fr-HT'): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date
  return dateObj.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

/**
 * Format date with time
 */
export function formatDateTime(date: string | Date, locale = 'fr-HT'): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date
  return dateObj.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Format relative time (e.g., "2 hours ago")
 */
export function formatRelativeTime(date: string | Date, locale = 'fr-HT'): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date
  const now = new Date()
  const diffMs = now.getTime() - dateObj.getTime()
  const diffMins = Math.floor(diffMs / (1000 * 60))
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffMins < 1) return "à l'instant"
  if (diffMins < 60) return `il y a ${diffMins} minute${diffMins > 1 ? 's' : ''}`
  if (diffHours < 24) return `il y a ${diffHours} heure${diffHours > 1 ? 's' : ''}`
  if (diffDays < 7) return `il y a ${diffDays} jour${diffDays > 1 ? 's' : ''}`

  return formatDate(dateObj, locale)
}

/**
 * Format phone number
 */
export function formatPhoneNumber(phone: string): string {
  // Remove all non-digit characters
  const cleaned = phone.replace(/\D/g, '')

  // Format for Haitian numbers
  if (cleaned.length === 10 && cleaned.startsWith('509')) {
    return `+509 ${cleaned.slice(3, 6)} ${cleaned.slice(6, 8)} ${cleaned.slice(8)}`
  }

  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)} ${cleaned.slice(4)}`
  }

  return phone
}

/**
 * Format file size
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes'

  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

/**
 * Format percentage
 */
export function formatPercentage(value: number, decimals = 1): string {
  return `${value.toFixed(decimals)}%`
}

/**
 * Truncate text with ellipsis
 */
export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return text.slice(0, maxLength).trim() + '...'
}

/**
 * Format slug (URL-friendly string)
 */
export function formatSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // Remove special characters
    .replace(/[\s_-]+/g, '-') // Replace spaces and underscores with hyphens
    .replace(/^-+|-+$/g, '') // Remove leading/trailing hyphens
}

/**
 * Capitalize first letter
 */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
}

/**
 * Format order status
 */
export function formatOrderStatus(status: string): string {
  const statuses: Record<string, string> = {
    pending: 'En attente',
    confirmed: 'Confirmée',
    processing: 'En traitement',
    shipped: 'Expédiée',
    delivered: 'Livrée',
    cancelled: 'Annulée',
  }

  return statuses[status] || status
}

/**
 * Format payment method
 */
export function formatPaymentMethod(method: string): string {
  const methods: Record<string, string> = {
    visa: 'Visa',
    natcash: 'Natcash',
    moncashwise: 'Mon Cash Wise',
    zelle: 'Zelle',
  }

  return methods[method] || method
}

export const reportCategories = {
  spam: 'Spam',
  abuse: 'Harassment or abuse',
  private_information: 'Personal information',
  other: 'Other',
}

export type ReportCategory = keyof typeof reportCategories

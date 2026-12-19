// Match the whole flag for editor selection and capture the token count for model hints.
export const contextFlagPattern = /(?<!\S)(?:--ctx[-_]size|--?context|-c)(?:\s+|=)(\d+)(?=$|[\s'"])/

export const base64Encode = (input: string): string => {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(input).toString('base64');
  } else if (typeof btoa === 'function') {
    return btoa(input);
  } else {
    throw new Error('Base64 encoding is not supported in this environment.');
  }
};

export const base64Decode = (input: string): string => {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(input, 'base64').toString('utf-8');
  } else if (typeof atob === 'function') {
    return atob(input);
  } else {
    throw new Error('Base64 decoding is not supported in this environment.');
  }
};

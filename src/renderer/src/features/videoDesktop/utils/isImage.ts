export const isImage = (data: string) => {
  const regex = /\.(jpg|png|gif|awebp|webp)$/i;
  return regex.test(data);
};

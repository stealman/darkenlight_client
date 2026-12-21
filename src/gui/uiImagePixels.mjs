// Shared by the Vite asset build and development-time canvas renderer.
export function prepareUiIcon(context, imagePath, saturation) {
    if (saturation === 1 || imagePath.startsWith('/images/icons/buttons/') ||
        imagePath.startsWith('/images/icons/affects/') || imagePath.startsWith('/images/icons/attributes/') ||
        imagePath.startsWith('/images/items/armor/') ||
        imagePath.startsWith('/images/items/resources/essences/')) return

    const {width, height} = context.canvas
    const image = context.getImageData(0, 0, width, height)
    const {data} = image
    for (let index = 0; index < data.length; index += 4) {
        const red = data[index], green = data[index + 1], blue = data[index + 2]
        const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722
        data[index] = luminance + (red - luminance) * saturation
        data[index + 1] = luminance + (green - luminance) * saturation
        data[index + 2] = luminance + (blue - luminance) * saturation
    }
    context.putImageData(image, 0, 0)
}

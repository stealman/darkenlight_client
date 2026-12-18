// The essence atlas has a slightly noisy blue-black matte. Only key pixels
// reachable from the outside so dark outlines and enclosed details survive.
function maskEssenceBackdrop({data, width, height}) {
    const pending = new Uint32Array(width * height)
    let count = 0
    function enqueue(pixel) {
        const offset = pixel * 4
        if (!data[offset + 3]) return
        const distance = Math.max(Math.abs(data[offset] - 6), Math.abs(data[offset + 1] - 6), Math.abs(data[offset + 2] - 11))
        if (distance > 4) return
        data[offset + 3] = 0
        pending[count++] = pixel
    }

    for (let x = 0; x < width; x++) {
        enqueue(x)
        enqueue((height - 1) * width + x)
    }
    for (let y = 1; y < height - 1; y++) {
        enqueue(y * width)
        enqueue(y * width + width - 1)
    }
    while (count) {
        const pixel = pending[--count]
        const x = pixel % width
        if (x > 0) enqueue(pixel - 1)
        if (x + 1 < width) enqueue(pixel + 1)
        if (pixel >= width) enqueue(pixel - width)
        if (pixel + width < pending.length) enqueue(pixel + width)
    }
}

// Shared by the Vite asset build and development-time canvas renderer.
export function prepareUiIcon(context, imagePath, saturation) {
    const essence = imagePath.startsWith('/images/items/resources/essences/')
    if (imagePath.startsWith('/images/items/armor/')) saturation = 1
    if (!essence && saturation === 1) return
    const {width, height} = context.canvas
    const image = context.getImageData(0, 0, width, height)
    if (essence) maskEssenceBackdrop(image)
    if (saturation !== 1) {
        const {data} = image
        for (let index = 0; index < data.length; index += 4) {
            const red = data[index], green = data[index + 1], blue = data[index + 2]
            const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722
            data[index] = luminance + (red - luminance) * saturation
            data[index + 1] = luminance + (green - luminance) * saturation
            data[index + 2] = luminance + (blue - luminance) * saturation
        }
    }
    context.putImageData(image, 0, 0)
}

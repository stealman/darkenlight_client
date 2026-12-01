export function createStatusBarBlocks(containerClass: string, blockClass: string, fillClass: string) {
    const container = document.createElement('div')
    container.className = containerClass
    const blocks: HTMLDivElement[] = []
    const fills: HTMLDivElement[] = []
    for (let i = 0; i < 10; i++) {
        const block = document.createElement('div')
        block.className = blockClass
        const fill = document.createElement('div')
        fill.className = fillClass
        block.appendChild(fill)
        container.appendChild(block)
        blocks.push(block)
        fills.push(fill)
    }
    return {container, blocks, fills}
}

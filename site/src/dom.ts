interface Props {
  className?: string; textContent?: string; href?: string; type?: string; placeholder?: string; checked?: boolean; open?: boolean;
  onclick?: () => void; onchange?: () => void; oninput?: () => void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Reads one of the pipeline's files. */
export async function json<T>(name: string): Promise<T> {
  const res = await fetch(`./${name}`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return res.json() as Promise<T>;
}

# Changelog

## 0.3.0

- `sampleCurve(s, n, terms?, out?)`: the curve at θ = i/n for any whole `n`,
  equal to `evaluateAt` at each point within 1e-11 of the curve's size, with no
  sine or cosine per term.

## 0.2.0

- `frameLoop` holds one callback per frame when its tick calls `start()`. In
  0.1.0 each such call added a second chain that never ended.
- `partialSum` reads each coefficient in place.
- `morphSpectra`, `alignStart` and `circleBetween`: one curve becoming another
  in its coefficients.
- `chainAt` takes `{ order, out }`.
- The LICENSE is in the package.

## 0.1.0

- First release: spectra, partial sums, epicycle chains, the lens, the frame
  loop and the API client.

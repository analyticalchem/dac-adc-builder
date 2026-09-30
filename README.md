# DAC/ADC Builder

Part 2 of a two-part teaching demonstration on operational amplifiers:
[Op Amp Basics](https://analyticalchem.github.io/op-amp-basics/) → **DAC/ADC Builder**.

Build a weighted-resistor digital-to-analog converter, then build around it, one stage at a time:

1. **DAC:** Vref, one switch and one binary-weighted resistor per bit (40R, 20R, 10R, 5R for four bits), and an inverting op amp with Rf = 8R. vDAC = −Rf (VD/RD + VC/RC + VB/RB + VA/RA), in 1 V steps from 0 to −15 V.
2. **Staircase ADC:** a comparator compares the DAC output with the analog input vi, and a clock, a gate and a counter set the bits. While the comparator is high the gate passes clock pulses; when the guess reaches vi the comparator goes low and the gate closes. There is no inverter: for a negative vi the DAC output (0 to −Vmax) goes to the comparator's + input and vi to its −; for a positive vi, Vref is made negative so the output runs 0 to +Vmax, and the inputs swap.
3. **Successive-approximation ADC:** an oscillator and a register set the bits. Each clock step tries one bit, from the MSB down, and keeps or drops it at once, so every step is a new guess and n bits take n steps.

The stages fill like a progress bar, each in its own colour (green, orange, blue). There is no separate results panel: the values are on the drawings, in DAC Setup, in the sentences under the drawings and in the Step Log, and the Converter panel says when a conversion is complete and how far the result is from vi.

With vi = +5.1 V (the start) the staircase stops at 0110 (+6 V) after 6 pulses, and at 0110 (−6 V) for −5.1 V; and the successive-approximation register tries 8, 4, 6, 5 and ends at 0101. DAC Setup shows the step size (the resolution), ΔV = Vmax/(2ⁿ − 1): 1 V for 4 bits and 14.7 mV for 10 bits at 15 V.

No build step and no dependencies: plain HTML, CSS and JavaScript.

## Running it

- **Locally:** open `index.html` in a browser (classic scripts, so double-clicking works).
- **GitHub Pages:** *Settings → Pages → Deploy from a branch*, default branch, `/ (root)`. Served at `https://analyticalchem.github.io/dac-adc-builder/`.

## What you can change

| Control | Effect |
|---|---|
| Bits (tick boxes, A first, or click a switch on the schematic), Digital value, Count up/down | The DAC's input in stage 1 |
| Number of bits, n (2 to 8) | Adds branches; the LSB resistor doubles with each bit (640R at 8 bits) |
| Vref (1 to 10 V) | The voltage of a 1; while a positive vi is being converted (stages 2 and 3) it turns negative, and its slider runs −10 to −1 V |
| Full scale, Vmax (1 to 20 V) | The output of the largest value; Rf is set to match, so the step is Vmax/(2^n - 1), and the op amps' supply is set to ±(Vmax + 1 V), so their outputs reach ±Vmax |
| Analog input, vi (−20 to +20 V, +5.1 V at the start) | The voltage to convert; its sign sets Vref's sign and which comparator input the DAC drives; changing it restarts the conversion |
| Clock one step, Run/Pause, Reset, Speed | Drive the clock in stages 2 and 3 |

## The model

Both op amps (the DAC and the comparator) have gain 10⁵, no input current, and supplies of ±(Vmax + 1 V) with 1 V of headroom, so outputs reach ±Vmax (±15 V at the start); the drawing shows the supply pins. The resistors are exact. The whole converter is one netlist solved by the shared modified-nodal-analysis solver at each clock step. An open switch carries no current, which is the same as 0 V on that resistor. A real ADC would hold vi with a sample-and-hold during the conversion; here changing vi starts again.

## Presentation mode

Press **Present** or **Alt + Shift + P** (Option + Shift + P on a Mac); Escape leaves it. Add `?present=1` to open ready to present.

## Files

```
index.html          page structure and text
css/styles.css      shared: tokens, components, themes, presentation mode
css/page.css        this page: layout
js/page.js          shared: theme, presentation mode, formatting, subscripts
js/plot.js          shared: canvas charts
js/schematic.js     shared: SVG circuit symbols
js/circuit.js       shared: netlist solver (modified nodal analysis)
js/dac.js           the DAC and the circuit around it (pure functions)
js/adc.js           staircase and successive-approximation converters (step logic)
js/dacview.js       DAC schematic (SVG)
js/blockview.js     block diagram for stages 2 and 3 (SVG)
js/main.js          wires stages, controls, converters and views
```

The shared files are identical in both series repositories (this one and Op Amp Basics); edit them together.

## License

MIT. See [LICENSE](LICENSE).

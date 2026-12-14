/** The words of each lab (17R): titles, what to learn, how to use it, what to observe at each level, the names of
 * quantities and the sentences of the step players. English here; Tamil and Telugu in labsCatalogTa.ts / labsCatalogTe.ts. */
import { labCatalogTa } from './labsCatalogTa';
import { labCatalogTe } from './labsCatalogTe';

export const labCatalogEn = {
  way: {
    easy: 'Guided: go through the parts in order.', moderate: 'Standard experiment: change one thing at a time.',
    difficult: 'Explore freely, then try the challenge.', advanced: 'Investigate: change the assumptions and test the limits.',
  },
  lab: {
    projectile: {
      title: 'Projectile motion', learn: 'How speed and angle set how far and how high a ball goes.', how: 'Set the speed and angle, then play the flight.',
      o_easy: 'The sideways speed never changes. The upward speed does.', o_moderate: 'Find the angle with the longest range. Then try 30° and 60°.',
      o_difficult: 'Challenge: from a 20 m roof, is 45° still the best angle?', o_advanced: 'Add air drag. How much range is lost at 20 m/s and at 60 m/s?',
    },
    pendulum: {
      title: 'Simple pendulum', learn: 'What sets the time of one swing.', how: 'Change the length and gravity, then play the swing.',
      o_easy: 'Make it four times longer. The time doubles.', o_moderate: 'Change the swing angle. The simple formula ignores it.',
      o_difficult: 'Challenge: up to which angle is the simple formula within 1%?', o_advanced: 'Compare the formula, the correction and the exact time at 90° and 120°.',
    },
    lens: {
      title: 'Lens and image', learn: 'Where a lens puts the image, and how large it is.', how: 'Move the object and watch the rays.',
      o_easy: 'Put the object at twice the focal length. The image is the same size.', o_moderate: 'Move the object inside the focus. The image turns upright.',
      o_difficult: 'Challenge: get a real image exactly twice as large.', o_advanced: 'Near the focus, how much does 1 cm of movement shift the image?',
    },
    circuit: {
      title: 'Resistors in a circuit', learn: 'How current and voltage share out in series and in parallel.', how: 'Choose series or parallel and set the resistors.',
      o_easy: 'In parallel, the total is smaller than each resistor.', o_moderate: 'Series shares the voltage. Parallel shares the current.',
      o_difficult: 'Challenge: choose R3 so the battery gives exactly 0.5 A.', o_advanced: 'Raise the inner resistance. What happens to the battery voltage?',
    },
    titration: {
      title: 'Acid and base titration', learn: 'How pH changes as base is added to an acid.', how: 'Add base with the slider and follow the curve.',
      o_easy: 'The pH jumps near the equivalence point.', o_moderate: 'For a weak acid, half way to equivalence the pH equals the pKa.',
      o_difficult: 'Challenge: why is the pH above 7 at equivalence for a weak acid?', o_advanced: 'Compare the formula with the exact pH at 0.01 mol/L. Where do they differ?',
    },
    kinetics: {
      title: 'Speed of a reaction', learn: 'How a first order reaction runs down, and what its half-life means.', how: 'Set the rate constant and move the time.',
      o_easy: 'Each half-life leaves half of what was there.', o_moderate: 'Change the starting amount. The half-life stays the same.',
      o_difficult: 'Challenge: how many kelvin double the rate at 50 kJ/mol?', o_advanced: 'Compare a low and a high activation energy over the same warming.',
    },
    balance: {
      title: 'Balancing equations', learn: 'Why atoms on both sides must be equal, and how to solve for the numbers.', how: 'Type an equation or pick one. Try your own numbers first.',
      o_easy: 'Change numbers in front, never inside a formula.', o_moderate: 'Balance the element that appears in the fewest places first.',
      o_difficult: 'Challenge: balance one with five substances by hand, then check.', o_advanced: 'For ions, the charge must balance too.',
    },
    molecule: {
      title: 'Molecule drawings', learn: 'How a line of text describes a molecule, and how to find its molar mass.', how: 'Pick a molecule or type its SMILES.',
      o_easy: 'Corners and line ends are carbon atoms.', o_moderate: 'Change one atom and watch the formula change.',
      o_difficult: 'Challenge: write two molecules with the formula C2H6O.', o_advanced: 'Write a ring with a side chain, and check the hydrogen count.',
    },
    functions: {
      title: 'Function explorer', learn: 'How numbers in a formula move and stretch its graph.', how: 'Type a formula with x, then move the sliders.',
      o_easy: 'The shift inside the bracket moves the graph sideways.', o_moderate: 'A negative stretch turns the graph over.',
      o_difficult: 'Challenge: make x² touch the point (3, 4) with its lowest point.', o_advanced: 'Stretch by 2. What happens to the slope and to the area?',
    },
    probability: {
      title: 'Chance lab', learn: 'How likely each number of successes is, and how real runs compare.', how: 'Set the tries, then compare theory with runs.',
      o_easy: 'Ten coin tosses do not always give five heads.', o_moderate: 'More runs bring the dots closer to the line.',
      o_difficult: 'Challenge: how many runs until the dots stay within 0.02?', o_advanced: 'When is the bell curve a good stand-in? Try 40 tries with a chance of 0.05.',
    },
    sorting: {
      title: 'Sorting', learn: 'How sorting methods compare and move numbers.', how: 'Type numbers, choose a method, and step through it.',
      o_easy: 'After each round, one more number is in its place.', o_moderate: 'Try a list that is already sorted. Which method notices?',
      o_difficult: 'Challenge: find a list that is bad for quick sort.', o_advanced: 'Compare how the counts grow when the list gets longer.',
    },
    searching: {
      title: 'Searching', learn: 'Why a sorted list can be searched much faster.', how: 'Choose a number to find and step through.',
      o_easy: 'Binary search throws away half the list each time.', o_moderate: 'Look for a number that is not there. Count the steps.',
      o_difficult: 'Challenge: how long must the list be before binary search needs 6 steps?', o_advanced: 'When does linear search win?',
    },
    bst: {
      title: 'Binary search tree', learn: 'How a tree keeps numbers in order while it grows.', how: 'Build a tree, then find, add or delete a key.',
      o_easy: 'Smaller goes left, larger goes right.', o_moderate: 'Insert sorted numbers. The tree becomes a chain.',
      o_difficult: 'Challenge: which order of 1 to 7 gives the lowest tree?', o_advanced: 'Delete a key with two children. Which key takes its place, and why?',
    },
    heap: {
      title: 'Heap', learn: 'How a heap always has the largest or smallest number on top.', how: 'Add a key, take the top, and watch it repair itself.',
      o_easy: 'Each parent is larger than its children in a max heap.', o_moderate: 'A new key climbs one level at a time.',
      o_difficult: 'Challenge: find an order with no swaps, and one with the most.', o_advanced: 'The children of place i are at 2i + 1 and 2i + 2. Check it in the array.',
    },
    regression: {
      title: 'Line of best fit', learn: 'How the least squares line is found, and how to predict with it.', how: 'Type points, one per line, or make new ones.',
      o_easy: 'The line goes through the middle of the points.', o_moderate: 'Move one point far away. How much does the line turn?',
      o_difficult: 'Challenge: find a learning rate that reaches the best line in 50 rounds.', o_advanced: 'Which learning rate makes the error run away?',
    },
    kmeans: {
      title: 'Grouping with k-means', learn: 'How points are sorted into groups by the nearest centre.', how: 'Choose how many groups, then step through the rounds.',
      o_easy: 'Points take the colour of the nearest centre.', o_moderate: 'The total distance never goes up from step to step.',
      o_difficult: 'Challenge: use the elbow to choose the number of groups.', o_advanced: 'The first rows are the starting centres. Reorder them. Do the groups change?',
    },
    pca: {
      title: 'Main directions (PCA)', learn: 'How to describe many columns with fewer.', how: 'Type rows of numbers, or make new ones.',
      o_easy: 'The first direction follows the longest spread of the points.', o_moderate: 'Put the points on one line. The first share becomes 100%.',
      o_difficult: 'Challenge: add a third column that adds no new information.', o_advanced: 'Multiply one column by 10. Why does the main direction turn?',
    },
    convolution: {
      title: 'Convolution', learn: 'How a small filter finds edges in a picture.', how: 'Change the grid or the filter and slide it across.',
      o_easy: 'Each result is nine products added up.', o_moderate: 'Padding keeps the size. Stride 2 halves it.',
      o_difficult: 'Challenge: make a filter that answers only to slanted lines.', o_advanced: 'What do ReLU and max pooling keep, and what do they lose?',
    },
    logic: {
      title: 'Logic gates', learn: 'How gates turn 0 and 1 into an answer.', how: 'Switch the inputs, or type your own expression.',
      o_easy: 'AND needs both. OR needs one.', o_moderate: 'Compare NOT (A OR B) with NOT A AND NOT B.',
      o_difficult: 'Challenge: build XOR using only NAND.', o_advanced: 'Write an expression that the lab can shorten by half.',
    },
    rc: {
      title: 'Charging a capacitor', learn: 'What the time constant RC means.', how: 'Set R, C and the time, and follow the curve.',
      o_easy: 'After one time constant, it is about 63% full.', o_moderate: 'Double R. Everything takes twice as long.',
      o_difficult: 'Challenge: choose R and C to reach 3 V from 5 V in 1 second.', o_advanced: 'After how many time constants is it 99% full? Link it to the cutoff frequency.',
    },
    subnet: {
      title: 'Subnetting: run my mistake', learn: 'How many computers a network can hold, and which addresses a computer never gets.', how: 'Answer first. Then run your own answer and see where it fails.',
      o_easy: 'Every network keeps its first and its last address.', o_moderate: 'Networks of one size start at equal steps.',
      o_difficult: 'Challenge: split a block without an overlap.', o_advanced: 'A link between two routers needs only two addresses. Which size is that?',
    },
  },
  w: {
    // physics
    speed: 'Speed', angle: 'Angle', gravity: 'Gravity', launch_height: 'Starting height', drag: 'Air drag', speed_across: 'Sideways speed', speed_up: 'Upward speed',
    max_height: 'Greatest height', flight_time: 'Time in the air', range: 'Range', range_drag: 'Range with air drag', distance: 'Distance', height: 'Height', path: 'Path', path_drag: 'Path with air drag',
    length: 'Length', swing_angle: 'Swing angle', damping: 'Friction', period: 'Time of one swing', frequency: 'Swings per second', period_corrected: 'Time with correction', period_exact: 'Exact time', formula_error: 'Error of the simple formula',
    time: 'Time', swing_real: 'Real swing', swing_simple: 'Simple formula',
    lens_type: 'Lens', convex: 'Convex', concave: 'Concave', focal_size: 'Focal length', object_distance: 'Object distance', object_height: 'Object height', focal_length: 'Focal length with sign', object_signed: 'Object distance with sign',
    image_distance: 'Image distance', magnification: 'Magnification', image_height: 'Image height', power: 'Power of the lens', now: 'Now', object: 'Object', image: 'Image',
    connection: 'Connection', series: 'Series', parallel: 'Parallel', voltage: 'Voltage', resistor_1: 'Resistor 1', resistor_2: 'Resistor 2', resistor_3: 'Resistor 3 (in series)', inner_resistance: 'Inner resistance', pair_resistance: 'R1 and R2 together',
    total_resistance: 'Total resistance', current: 'Current', terminal_voltage: 'Battery voltage in use', voltage_1: 'Voltage across R1', voltage_2: 'Voltage across R2', pair_voltage: 'Voltage across both', current_1: 'Current in R1', current_2: 'Current in R2', power_used: 'Power used',
    switch: 'Switch', charging: 'Charging', discharging: 'Discharging', resistance: 'Resistance', capacitance: 'Capacitance', time_constant: 'Time constant', capacitor_voltage: 'Capacitor voltage', stored_energy: 'Stored energy', cutoff: 'Cutoff frequency',
    // chemistry
    acid_type: 'Acid', strong_acid: 'Strong acid', weak_acid: 'Weak acid', acid_conc: 'Acid concentration', acid_volume: 'Acid volume', base_conc: 'Base concentration', base_volume: 'Base added', pka: 'pKa of the acid',
    acid_amount: 'Amount of acid', base_amount: 'Amount of base', equivalence: 'Equivalence volume', oh_conc: 'OH⁻ concentration', h_conc: 'H⁺ concentration', ph: 'pH', salt_ratio: 'Salt to acid ratio', salt_conc: 'Salt concentration', ph_exact: 'Exact pH',
    start_conc: 'Starting concentration', rate_constant: 'Rate constant at 298 K', activation_energy: 'Activation energy', temperature: 'Temperature', rate_at_temp: 'Rate constant now', half_life: 'Half-life', conc_left: 'Concentration left', rate_now: 'Rate now', percent_left: 'Left',
    equation: 'Equation', coefficient_of: 'Number in front of {{n}}', element: 'Element', left_side: 'Left', right_side: 'Right', charge: 'Charge', molecule: 'Molecule', formula: 'Formula', molar_mass: 'Molar mass', mass_of: 'Mass of {{n}}', atomic_masses: 'Atomic masses', atom_count: 'Atoms', ring_count: 'Rings',
    water: 'Water', co2: 'Carbon dioxide', methane: 'Methane', ethanol: 'Ethanol', acetic: 'Acetic acid', benzene: 'Benzene', glucose: 'Glucose', urea: 'Urea', aspirin: 'Aspirin', caffeine: 'Caffeine', paracetamol: 'Paracetamol', vitamin_c: 'Vitamin C',
    // maths
    base_function: 'Formula f(x)', stretch_up: 'Stretch up (a)', shift_right: 'Move right (h)', shift_up: 'Move up (k)', squeeze: 'Squeeze sideways (b)', at_x: 'At x', inside_value: 'Value inside: b(x - h)', base_value: 'f of that value', new_value: 'New y', slope_there: 'Slope there', area_0_x: 'Area from 0 to x',
    x: 'x', y: 'y', new_graph: 'a f(b(x - h)) + k', base_graph: 'f(x)', tries: 'Tries', chance: 'Chance of success', successes: 'Successes', runs: 'Runs', seed: 'Seed', ways: 'Ways to choose', probability: 'Probability', expected: 'Expected successes', spread: 'Standard deviation',
    share_seen: 'Seen in the runs', bell: 'Bell curve', theory: 'Theory', simulated: 'Runs',
    // computer science
    computers: 'Computers', ip_address: 'Address', ip_block: 'Block', ip_networks: 'Networks', network_address: 'Network address', broadcast_address: 'Broadcast address', first_address: 'First address for a computer', last_address: 'Last address for a computer',
    algorithm: 'Method', bubble: 'Bubble sort', selection: 'Selection sort', insertion: 'Insertion sort', merge: 'Merge sort', quick: 'Quick sort', heapsort: 'Heap sort', linear: 'Linear search', binary: 'Binary search', list: 'List', comparisons: 'Comparisons', moves: 'Moves',
    pass_n: 'Round {{n}}', target: 'Number to find', look_n: 'Look {{n}}', comparing: 'Comparing', moved: 'Moved', in_place: 'In place', waiting: 'Waiting', list_size: 'Numbers in the list', linear_count: 'Linear search looks', binary_count: 'Binary search looks', worst_case: 'Most looks needed',
    insert_order: 'Insert in this order', level_count_n: 'Keys on level {{n}}', tree_height: 'Height (levels)', next_larger: 'Next larger key', root_after: 'New root', delete_key: 'Delete', visit_n: 'Visit {{n}}', search_key: 'Search for', tree: 'Tree', empty_tree: 'The tree is empty.', node_count: 'Keys', best_height: 'Lowest possible height', key: 'Key',
    do_find: 'Find', do_insert: 'Add', do_delete: 'Delete', do_inorder: 'In order', do_preorder: 'Pre-order', do_postorder: 'Post-order', do_levelorder: 'Level by level', do_push: 'Add', do_pop: 'Take the top',
    heap_kind: 'Heap', min_heap: 'Min heap', max_heap: 'Max heap', swaps_n: 'Swaps when adding {{n}}', top_n: 'Top after key {{n}}', swaps: 'Swaps in all', heap_top: 'Top', top_after_pop: 'Top after taking one', array: 'Array', empty_heap: 'The heap is empty.',
    // data
    points: 'Points', slope: 'Slope m', intercept: 'Intercept c', predicted_y: 'Predicted y', mean_x: 'Mean of x', mean_y: 'Mean of y', sxx: 'Spread of x', sxy: 'x and y together', best_line: 'Best line', correlation: 'Correlation r', r_squared: 'r²', sum_errors: 'Sum of squared errors', learning_rate: 'Learning rate', mean_error: 'Mean squared error', round: 'Round', best_error: 'Lowest possible error',
    centres: 'Centres', point: 'Point', centre: 'Centre', distance_2: 'Squared distance', dx: 'Difference in x', dy: 'Difference in y', distance_n: 'Squared distance of {{n}}', inertia: 'Total squared distance', centre_x: 'New x of centre 1', group_size: 'Points in group 1', sum_x: 'Sum of their x', group_n: 'Group {{n}}', centre_n: 'C{{n}}', group_count: 'Number of groups', rounds: 'Rounds',
    var_x: 'Variance of x', var_y: 'Variance of y', cov_xy: 'Covariance', eigen_1: 'Largest eigenvalue', first_share: 'Share of direction 1', share_n: 'Share of direction {{n}}', component_n: 'Direction {{n}}', scores: 'Points seen along the main directions',
    grid: 'Grid', kernel: 'Filter', stride: 'Stride', padding: 'Padding', output_place: 'Result at (row, column)', cell_value: 'Result', row_n: 'Row {{n}}', feature_map: 'Result map', max_pool: 'Max pooling 2 × 2',
    kernel_same: 'No change', kernel_vertical: 'Vertical edges', kernel_horizontal: 'Horizontal edges', kernel_sharpen: 'Sharpen', kernel_outline: 'Outline',
    expression: 'Expression', input_n: '{{n}}', output: 'Output', gate_n: 'Gate {{n}}', ones_count: 'Rows with output 1', ones_when_0: 'When A = 0', ones_when_1: 'When A = 1',
  },
  trace: {
    start: '{{n}} numbers to sort.', compare: 'Compare {{a}} and {{b}}.', swap: 'Swap {{a}} and {{b}}.', placed: '{{a}} is in its place.', no_swaps: 'No swaps this round, so the list is sorted.', new_min: '{{a}} is the smallest so far.', take: 'Take {{a}} and move it left to its place.',
    split: 'Split into [{{left}}] and [{{right}}].', merged: 'Merged: {{list}}.', pivot: '{{a}} is the pivot. Smaller numbers go to its left.', heap_ready: 'The list is now a max heap.', sorted: 'Sorted with {{comparisons}} comparisons.',
    search_start: 'Looking for {{target}} in {{n}} numbers.', found: 'Found {{a}} at place {{at}} after {{comparisons}} looks.', not_here: '{{a}} is not {{target}}. Go on.', go_right: '{{a}} is smaller than {{target}}. Keep the right half.', go_left: '{{a}} is larger than {{target}}. Keep the left half.', not_found: '{{target}} is not in the list. {{comparisons}} looks.',
    tree_found: 'Found {{a}} after {{comparisons}} comparisons.', tree_left: '{{a}} is smaller than {{b}}. Go left.', tree_right: '{{a}} is larger than {{b}}. Go right.', tree_missing: '{{a}} is not in the tree.', tree_put_left: '{{a}} goes to the left of {{b}}.', tree_put_right: '{{a}} goes to the right of {{b}}.', tree_root: '{{a}} is the root.',
    tree_next: '{{a}} has two children, so the next larger key {{b}} takes its place.', tree_gone: '{{a}} is gone. The order still holds.', visit: 'Visit {{n}}: {{a}}.',
    heap_add: 'Add {{a}} at the end.', heap_stay: '{{a}} and {{b}} are in the right order. Done.', heap_up: '{{a}} climbs over {{b}}.', heap_down: '{{a}} sinks below {{b}}.', heap_take: 'Take {{a}} from the top. {{b}} moves up from the end.',
    k_assign: 'Each point joins its nearest centre.', k_move: 'Each centre moves to the middle of its points.', k_done: 'No point changes its group. Finished.',
  },
  run: {
    net: '{{net}} has {{total}} addresses: {{from}} to {{to}}.', some: 'Computers {{a}} to {{b}} connect: {{from}} to {{to}}.', one: 'Computer {{n}} gets {{address}} and connects.',
    all: 'All {{n}} computers connect. Free addresses left: {{left}}.', broadcast: 'Computer {{n}} would get {{address}}. That is the broadcast address, so it cannot connect.',
    outside: 'Computers {{a}} to {{b}} get nothing: this network has no more addresses.', outside_one: 'Computer {{n}} gets nothing: this network has no more addresses.',
    group: '{{n}} computers in {{net}}:', group_all: '{{n}} computers in {{net}}: all connect. It has {{usable}} usable addresses.',
    not_aligned: '{{address}} is not a network address for /{{prefix}}. These networks start every {{size}} addresses, for example at {{before}} or {{after}}.',
    not_inside: '{{net}} is outside the block {{block}}.', shared: '{{a}} and {{b}} share the addresses {{from}} to {{to}}.',
    twice: 'Computer {{na}} in {{a}} and computer {{nb}} in {{b}} would both get {{address}}.', no_shared: 'No two networks share an address.',
    not_holding: 'The network {{net}} goes from {{from}} to {{to}}. It does not hold {{ip}}.', network_right: '{{address}} is the network address.', broadcast_right: '{{address}} is the broadcast address.',
    first_right: 'The first computer gets {{address}} and connects.', last_right: 'The last computer gets {{address}} and connects.', broadcast_wrong: '{{address}} is not the last address in the network of {{ip}}.',
    first_taken: 'The first computer would get {{address}}. That is the network address, so it cannot connect.', last_taken: 'The last computer would get {{address}}. That is the broadcast address, so it cannot connect.',
    first_wrong: '{{address}} is not the first address a computer can use here.', last_wrong: '{{address}} is not the last address a computer can use here.',
    span: '{{net}} goes from {{from}} to {{to}}.', share_none: 'These two networks share no address.',
    work_need: '{{hosts}} computers and 2 reserved addresses make {{need}}. The smallest size with room is {{total}} addresses: /{{prefix}}.', work_order: 'Start with the largest group, then go down in size.',
    work_place: '{{hosts}} computers and 2 reserved addresses make {{need}}. The smallest size with room is {{total}}: {{net}}, up to {{to}}.',
    work_step: 'A /{{prefix}} network has {{total}} addresses, so these networks start every {{total}} addresses.', work_between: '{{ip}} lies in {{net}}. The network address is {{from}} and the broadcast address is {{to}}.',
    work_range: 'Computers use the addresses between them: {{from}} to {{to}}.',
  },
  mistake: {
    reserved: {
      name: 'The two reserved addresses were forgotten', why: '{{net}} has {{total}} addresses, but the first is the network address and the last is the broadcast address. Only {{usable}} are for computers.',
      tip: 'Add 2 to the number of computers first: {{hosts}} + 2 = {{need}}. Then choose the size.', tip_range: 'Computers start one after the network address and stop one before the broadcast address.',
    },
    too_small: { name: 'The network is too small', why: '{{net}} has only {{total}} addresses for {{hosts}} computers.', tip: 'Go up through 4, 8, 16, 32, 64 and so on until you reach at least {{need}}.' },
    overlap: { name: 'Two networks overlap', why: '{{a}} and {{b}} both hold {{from}} to {{to}}. Two computers could get the same address.', tip: 'Start each network after the broadcast address of the one before it.' },
    not_aligned: { name: 'This is not a network address', why: 'A /{{prefix}} network can start only every {{size}} addresses. {{address}} is not one of those places.', tip: 'Near it, networks of this size start at {{before}} and {{after}}.' },
    larger: { name: 'It works, but it is larger than needed', why: '{{net}} has {{usable}} usable addresses for {{hosts}} computers.', tip: 'Try the next smaller network. Does everyone still fit?' },
    unknown: { name: 'We cannot name this mistake', why: 'No rule in our library fits this answer, and we do not guess.', tip: 'Look at the lines of the run, then compare with the worked solution.' },
    none: 'There is no mistake to name. Your answer works.', also: 'Also in this answer', remember: 'Remember', by_rule: 'Named by a fixed rule, not by AI.',
  },
  subnet: {
    steps: 'Steps of this lab', try: 'Try', run: 'Run', name: 'Name it', fix: 'Fix', prove: 'Prove', step_n: 'Step {{n}}: {{name}}',
    q_try: 'A department has {{hosts}} computers. Which network size fits?', q_try_hint: 'Choose the smallest network with room for all of them.',
    q_size: 'A department has {{hosts}} computers. What is the smallest network size that fits?', q_range: 'A computer has the address {{address}}/{{prefix}}. Describe its network.',
    q_split: 'Split {{block}} into one network for each group. Give each group the smallest network that fits. No overlap.', q_find_overlap: 'Two of these networks overlap. Which two?',
    size: 'Network size', type_size: 'Or type a size', size_hint: 'From /8 to /30. /31 and /32 are special and not covered in this lab.', group: '{{n}} computers', link: 'Link between two routers: 2 addresses', format: 'Write it like 10.0.0.0/24.',
    bad_prefix: 'Type a size from /8 to /30.', bad_special: '/31 and /32 are special and not covered in this lab.', bad_address: 'Type an address like 10.0.0.1.', bad_network: 'Type an address and a size, like 10.0.0.0/24.', bad_pair: 'Choose exactly two networks.',
    run_mine: 'Run my answer', your_answer: 'Your answer: {{answer}}', running: 'Giving out the addresses one by one', skip: 'Skip to the end', again: 'Play again', run_lines: 'What happens, line by line',
    c_network: 'Network address', c_computer: 'Computer connected', c_free: 'Free', c_broadcast: 'Broadcast address', c_failed: 'Cannot connect', each: 'Each square is {{n}} addresses.',
    grid_alt: '{{net}}: {{given}} of {{usable}} usable addresses are in use.', grid_fail: 'Computer {{n}} cannot connect.', map_alt: 'Where the networks lie from {{from}} to {{to}}: {{list}}',
    to_fix: 'Fix it', to_prove: 'Prove it', fix_hint: 'Move the slider. The network is filled again at every step.', fix_state: '/{{prefix}}, {{usable}} usable addresses', usable: 'Usable addresses', mask: 'Mask',
    fix_small: 'Not enough room. Computer {{n}} cannot connect.', fix_large: 'Everyone connects, but a smaller network also fits.', fix_best: 'Everyone connects. This is the smallest network that fits.',
    prove_hint: 'A new question, with no help.', check: 'Check my answer', right: 'Right.', usual_plan: 'Your plan is right too. The usual plan, largest group first: {{plan}}', wrong: 'Not right yet. See your answer run.', works: 'It works, but a smaller one fits too.',
    retry: 'Try again', show_work: 'Show the worked solution', work: 'Worked solution', right_answer: 'Right answer', new: 'New question', next_level: 'Level of the new question',
    saving: 'Saving', saved: 'Saved. Checked by the server.', not_saved: 'Not saved. The lab works without saving.', help_is: 'Help used: {{help}}',
    t_size: 'Subnetting: {{hosts}} computers', t_range: 'Subnetting: the network of {{address}}/{{prefix}}', t_split: 'Subnetting: split {{block}} for {{hosts}} computers', t_find_overlap: 'Subnetting: find the overlap',
  },
  no: {
    nothing: 'There is nothing to ask here. Try the sliders.',
    parallel: 'The object is at the focus. The rays leave parallel, so there is no image.', no_value: 'These settings have no answer. Change one of them.', formula: 'This formula is not clear. Use x, numbers and + - * / ^.', formula_hint: 'Write 2*x, not 2x. You can use sin, cos, exp, ln, sqrt, abs.',
    flat: 'With b = 0 the graph is a flat line. Choose another b.', logic: 'Not clear. Use A to D with AND, OR, NOT, XOR, NAND, NOR.', gates: 'There is no gate in this expression.', same_x: 'Every x is the same, so no line can be fitted.', same_rows: 'Every row is the same, so there is no direction.', runaway: 'The learning rate is too large: the error grows.',
  },
  sorts: {
    bubble: 'Compare neighbours and swap. The largest number rises to the end.', selection: 'Find the smallest number and put it first. Repeat.', insertion: 'Take the next number and slide it left to its place.',
    merge: 'Split the list in half, sort each half, then join them in order.', quick: 'Put smaller numbers left of a pivot and larger ones right. Repeat on both sides.', heapsort: 'Make a heap, then take the largest number again and again.',
  },
  searches: { linear: 'Look at each number from the start until it is found.', binary: 'Look at the middle. Then keep only the half that can hold the number.' },
  chem: {
    formula: 'This formula is not clear: {{detail}}', element: 'There is no element {{detail}} in our table.', arrow: 'Write both sides with -> between them.', one_side: 'One side is empty.', impossible: 'This cannot be balanced. An element is missing on one side.',
    many_ways: 'This has more than one way to balance, so there is no single answer.', too_big: 'This equation is too large for the lab.', smiles: 'This SMILES is not clear. Check the brackets and ring numbers.', drawing: 'This molecule could not be drawn.',
  },
  connect: 'How the quantities connect', same_list: 'Your list, with each method', growth: 'How the work grows', tree_rule: 'Everything left of a key is smaller. Everything right is larger.', heap_rule_max: 'In a max heap, each parent is larger than its children.', heap_rule_min: 'In a min heap, each parent is smaller than its children.',
  fit_label: 'Best line: y = {{slope}} x + {{intercept}}', fit_rule: 'The best line has the smallest sum of squared errors.', descent: 'The same line, found step by step downhill', kmeans_rule: 'Each point belongs to the nearest centre. Each centre is the middle of its points.', elbow: 'Total distance for 1 to 4 groups: look for the bend',
  pca_rule: 'Direction 1 follows the widest spread. Direction 2 is at a right angle to it.', pca_wide: 'Your rows have {{n}} columns. See the points along the main directions in Try it.',
  equal: 'Equal', not_equal: 'Not equal', equation_hint: 'Example: CH4 + O2 -> CO2 + H2O. Write charges as Fe^3+.', balance_yourself: 'Your numbers', balanced: 'Balanced, with the smallest whole numbers.', balanced_not_smallest: 'Balanced. Can you find smaller whole numbers?', not_balanced_yet: 'Not balanced yet.',
  balance_unknowns: 'Put an unknown number in front of each substance.', balance_row: 'Count {{element}} on both sides.', balance_solved: 'Solve the lines together. The smallest whole numbers are the answer.',
  own_molecule: 'My own', smiles_hint: 'SMILES writes a molecule as text: CCO is ethanol, = is a double bond, c1ccccc1 is a ring.', own_kernel: 'My own', conv_rule: 'The filter slides over the grid. At each place, nine products are added.', conv_size: 'Size: ({{n}} + 2 × {{p}} - {{k}}) / {{s}} + 1 = {{out}}',
  logic_hint: 'Example: (A AND B) OR NOT C', logic_rule: 'Blue parts are 1. The answer flows to the output.', shortest: 'Shortest form', truth_table: 'Truth table', your_rows: 'Your rows', bad_rows: 'Type {{min}} to {{max}} rows with the same number of columns.', rows_hint: 'One row per line, for example 2.5, 2.4',
  lens_real: 'Real image: it can fall on a screen.', lens_virtual: 'Virtual image: you see it through the lens.', lens_inverted: 'It is upside down.', lens_upright: 'It is upright.',
};

export const labCatalogStrings = { en: labCatalogEn, ta: labCatalogTa, te: labCatalogTe };

# AC-4 answer-key review

Generated 2026-12-17T04:13:45.218Z from recorded hook fixtures: 1 exercises in 16 agent runs, $0.1231 of Haiku.
For each row, read the code and mark Key correct? with y or n. AC-4 passes at 90% or more.

| # | Type | Concept | Question | Key | Code | Builder-checked | Key correct? | Note |
|---|---|---|---|---|---|---|---|---|
| 1 | multiple-choice | testing-async-code | The student runs `node --test add.test.js`. The file has one test whose body is a plain synchronous function: it calls add(2, 3) from add.js, which returns 5, and then calls assert.strictEqual(add(2, 3), 5). Nothing else is in the file. What does the test runner report for this test?<br>A. The test is reported as failed, because add.js has a comment line at the top<br>B. The test is reported as passed, because the assertion succeeds and the test function finishes without throwing<br>C. The test runner crashes the whole process and prints nothing about the test<br>D. The test is skipped, because the test function has no return value | B. The test is reported as passed, because the assertion succeeds and the test function finishes without throwing | add.test.js<br>test('add(2,3) equals 5', () => {<br>  assert.strictEqual(add(2, 3), 5);<br>}); | no |  |  |

## About this sheet

This sheet comes from prompts that were tried on 2026-12-16 and then taken out. **The app doesn't use them.** No person has marked it, so the mark columns are blank. The run stopped at its $0.12 spending guard after 16 agent runs on the small recorded repo. It never reached the chat server code. A separate Claude agent counted the one key as right.

The [Build and Test summary](./build-and-test-summary.md) compares all the sheets.

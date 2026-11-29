/** Shared fakes for the U1a contracts (unit-of-work-dependency.md, "Contracts and their owners"). */
export { FakeBuilderBridge, type FakeBuilderBridgeOptions, type FakeVerdict } from "./fake-builder-bridge";
export { FakeClock } from "./fake-clock";
export { FakeTutorModel, type FakeAgentStep, type FakeJsonStep, type FakeModelRequest, type FakeScript } from "./fake-tutor-model";
export { InMemoryFileSystem, type RecordedWrite } from "./in-memory-file-system";
export { RecordedSpawns, type SpawnCall } from "./recorded-spawns";
export { testFlashcardType, testNoteType, TestFlashcardFields, TestFlashcardResponse } from "./test-component-type";
export { RecordingFeedSink, type FeedCall } from "./recording-feed-sink";
export { FakeIpcMain, FakeWindowContents } from "./fake-ipc";
export { FakePiApi, FAKE_STATUS, PASSING_SETUP } from "./fake-pi-api";

# The spec's tests beside Go's

This page maps each of the 121 tests and benchmarks of `looprail/internal/spec` to the Blood test of `blood/internal/spec` that asserts the same things. A Go table of cases stays one Blood test. [Blood's spec beside Go's](blood-spec.md) describes the package.

- Every Go test has its Blood test. The Blood tests beyond them hold what only the port needs: the bounds of a walk, a hostile file, the field table, the rules shared between files and the order of the checks.
- `TestTheLRPCheckReadsEveryLoadRule` reads Go's rule files, which the lrp check reads. Blood's `register adds the rules of rules.go` holds the 219 Blood rules to them byte for byte, so the check covers both.
- `BenchmarkParse` is the benchmark `bench_parse`, and its test holds its input to the fixture Go reads.
- `TestSpecDump` writes Go's ground truth, and `every case of the ground truth loads as Go loads it` reads it.

| Go file | Go test | Blood file and test |
| ------- | ------- | ------------------- |
| `agents_test.go` | `TestNamedAgentRules` | `agents_tests.blood`: named agent rules; `agents_tests.blood`: the agent of a step names a named agent and nothing else |
| `agents_test.go` | `TestParseAgentSet` | `agents_tests.blood`: a --set of a named agent parses |
| `agents_test.go` | `TestACPProvidersAreTheRecipes` | `agents_tests.blood`: acp providers are the recipes |
| `agents_test.go` | `TestRemovedAgentsAndProvidersFailInTheLRPsWords` | `agents_tests.blood`: removed agents and providers fail in the LRP's words; `agents_tests.blood`: the agent of a step names a named agent and nothing else |
| `attempts_test.go` | `TestAStepWithoutAttemptFieldsRunsOnceWithNoLimit` | `attempts_tests.blood`: a step without attempt fields runs once with no limit |
| `attempts_test.go` | `TestAttemptFieldsReadTheSameFromTOMLAndJSON` | `attempts_tests.blood`: attempt fields read the same from TOML and JSON |
| `attempts_test.go` | `TestAttemptFieldsOnlyLoadOnTheirKinds` | `attempts_tests.blood`: attempt fields only load on their kinds |
| `bench_test.go` | `BenchmarkParse` | `bench_tests.blood`: the bench file is the fixture and parses (and the benchmark `bench_parse` beside it) |
| `decisionmodels_test.go` | `TestDecisionModelRules` | `decisionmodels_tests.blood`: decision model rules; `decisionmodels_tests.blood`: a decision-model step names a decision model whose providers take its questions |
| `decisionmodels_test.go` | `TestDecisionModelSharesNameWithInheritedAgent` | `decisionmodels_tests.blood`: decision model shares name with inherited agent |
| `decisionmodels_test.go` | `TestDecisionModelLookup` | `decisionmodels_tests.blood`: decision model lookup |
| `decisionmodels_test.go` | `TestSetPinsADecisionModel` | `decisionmodels_tests.blood`: a --set pins a decision model |
| `decisionmodels_test.go` | `TestDecisionLLMBackend` | `decisionmodels_tests.blood`: decision llm backend |
| `decisionmodels_test.go` | `TestQuestionOutputs` | `decisionmodels_tests.blood`: question outputs |
| `deprecated_test.go` | `TestDeprecationsListWhatAFileSets` | `pin_tests.blood`: deprecations list what a file sets |
| `deprecated_test.go` | `TestEveryDeprecationIsAPlace` | `since_tests.blood`: every deprecation is a place |
| `deprecated_test.go` | `TestNothingIsDeprecatedAt100` | `pin_tests.blood`: nothing is deprecated at 1.0.0 |
| `deprecated_test.go` | `TestADeprecatedRowFieldIsReportedOnItsRowAlone` | `pin_tests.blood`: a deprecated row field is reported on its row alone |
| `dump_test.go` | `TestSpecDump` | `ground_tests.blood`: every case of the ground truth loads as Go loads it |
| `files_test.go` | `TestFilesReadASharedLooprailOnce` | `decode_tests.blood`: files read a file once; `runs_tests.blood`: files read a looprail that two others run once |
| `files_test.go` | `TestALoadDoesNotSeeAnEarlierLoadsChanges` | `decode_tests.blood`: a load does not see an earlier load's changes |
| `fixstep_test.go` | `TestAFixStepRunsInTheFailedStepsFolderAndEnv` | `pin_tests.blood`: a fix step runs in the failed step's folder and env |
| `fixstep_test.go` | `TestAFixStepNeedsWhatItsKindRuns` | `pin_tests.blood`: a fix step needs what its kind runs |
| `human_test.go` | `TestAHumanStepsOutputsFollowItsInput` | `human_tests.blood`: a human step's outputs follow its input |
| `human_test.go` | `TestAHumanStepsOptionsReferenceAList` | `human_tests.blood`: a human step's options reference a list |
| `keywalk_test.go` | `TestKeyPlacesOfKeepsKeyPlaces` | `decode_tests.blood`: key places are the same on every walk |
| `looprail_test.go` | `TestExamplesLoad` | `looprail_tests.blood`: the examples load |
| `looprail_test.go` | `TestJSONMatchesTOML` | `decode_tests.blood`: JSON matches TOML |
| `looprail_test.go` | `TestJSONStepAsTOMLDecodesIt` | `decode_tests.blood`: a JSON step as TOML decodes it |
| `looprail_test.go` | `TestEmptyListsJSON` | `steps_tests.blood`: empty lists in JSON break their rules |
| `looprail_test.go` | `TestWholeFloats` | `decode_tests.blood`: whole floats |
| `looprail_test.go` | `TestValidation` | `looprail_tests.blood`: every rule fails a file that breaks it |
| `looprail_test.go` | `TestBaseLoads` | `looprail_tests.blood`: the base file loads |
| `looprail_test.go` | `TestAheadGateNeedsMaxLoops` | `steps_tests.blood`: an ahead gate needs max_loops |
| `looprail_test.go` | `TestChoiceThroughEach` | `looprail_tests.blood`: a choice compared through each is one of its values |
| `looprail_test.go` | `TestCheckInputs` | `looprail_tests.blood`: check inputs checks each input against its schema |
| `looprail_test.go` | `TestCheckOutputs` | `foundation_tests.blood`: check outputs takes declared outputs and refuses the rest |
| `looprail_test.go` | `TestLimits` | `limits_tests.blood`: limits parse, resolve and key what counts against them |
| `looprail_test.go` | `TestConfig` | `tmpdirs_tests.blood`: config sets enable_nix and holds its keys |
| `looprail_test.go` | `TestAnLLMRowResolvesItsHarnessAndLimitKey` | `limits_tests.blood`: an llm row resolves its harness and limit key |
| `looprail_test.go` | `TestListItems` | `looprail_tests.blood`: a list's items are checked against its items |
| `looprail_test.go` | `TestEachFields` | `looprail_tests.blood`: each knows the fields of its items |
| `looprail_test.go` | `TestAppendChecksTheListItLeaves` | `looprail_tests.blood`: append checks the list it leaves |
| `mcpservers_test.go` | `TestMCPServerRules` | `mcpservers_tests.blood`: mcp server rules; `mcpservers_tests.blood`: an mcp step names a server of the file and sends it nothing of its own |
| `mcpservers_test.go` | `TestAStepThatNamesAServerTakesItsVariables` | `mcpservers_tests.blood`: a step that names a server takes its variables |
| `metadata_test.go` | `TestMetadataLoads` | `decode_tests.blood`: metadata loads |
| `metadata_test.go` | `TestMetadataRules` | `decode_tests.blood`: metadata rules |
| `metadata_test.go` | `TestMetadataRulesJSON` | `decode_tests.blood`: metadata rules in JSON |
| `metadata_test.go` | `TestConfigKeys` | `decode_tests.blood`: config and metadata keys are those of their tables |
| `metadata_test.go` | `TestNestedLooprailsCheckTheirOwnVersion` | `runs_tests.blood`: each looprail a file runs checks its own spec version |
| `operator_test.go` | `TestAFileWithoutAnOperatorHasNone` | `operator_tests.blood`: a file without an operator has none |
| `operator_test.go` | `TestOperatorDefaults` | `operator_tests.blood`: an operator takes its defaults |
| `operator_test.go` | `TestOperatorStatusEvery` | `operator_tests.blood`: status_every sets how often the operator posts |
| `operator_test.go` | `TestStatusEveryNeedsSpec112` | `operator_tests.blood`: status_every needs spec 1.1.2 |
| `operator_test.go` | `TestOperatorFields` | `operator_tests.blood`: the operator's fields load, its brief with them |
| `operator_test.go` | `TestOperatorRules` | `operator_tests.blood`: operator rules |
| `operator_test.go` | `TestANamedAgentTheOperatorNamesIsUsed` | `operator_tests.blood`: a named agent the operator names is used |
| `operator_test.go` | `TestAChildLooprailWithAnOperatorLoads` | `operator_tests.blood`: a child looprail with an operator loads |
| `operator_test.go` | `TestSetCannotChangeTheOperatorsAgent` | `operator_tests.blood`: a --set cannot change the operator's agent |
| `outputs_test.go` | `TestLooprailOutputsLoad` | `runs_tests.blood`: a looprail's outputs load into the looprail step that runs it |
| `outputs_test.go` | `TestLooprailOutputsFailToLoad` | `runs_tests.blood`: a looprail's outputs, and what a parent reads of them, fail to load |
| `outputs_test.go` | `TestLooprailOutputsThroughTwoLevels` | `runs_tests.blood`: a looprail's outputs pass through a looprail that runs it |
| `outputs_test.go` | `TestLooprailOutputsBeforeTheChildLoads` | `runs_tests.blood`: a reference to a looprail step's output loads before its looprail does |
| `outputs_test.go` | `TestLooprailOutputsKeepJSONOrder` | `runs_tests.blood`: a JSON looprail's outputs keep the order it writes them in |
| `outputs_test.go` | `TestLooprailOutputsNeedTheirSpec` | `runs_tests.blood`: a looprail's outputs need their spec |
| `pin_test.go` | `TestLLMLabelNamesTheModelAndNeverTheCommand` | `pin_tests.blood`: an llm row's label names its model and never its command |
| `pin_test.go` | `TestPinAgentPinsAndUnpinsAndKeepsTheRestOfASet` | `pin_tests.blood`: pin_agent pins, unpins and keeps the rest of a set |
| `plain_test.go` | `TestDecoderErrorsNameNoGoTypes` | `decode_tests.blood`: decoder errors name no Go types |
| `refs_test.go` | `TestStepRefs` | `refs_tests.blood`: each step lists the references it holds |
| `request_test.go` | `TestRequestRefs` | `request_tests.blood`: a request records its env variables and renders its arguments |
| `request_test.go` | `TestRequestRefsAreChecked` | `request_tests.blood`: the references of a request's arguments are checked |
| `rules_test.go` | `TestTheLRPCheckReadsEveryLoadRule` | `rules_tests.blood`: register adds the rules of rules.go (the lrp check reads Go's rule files; this test holds the 219 Blood rules to them) |
| `runs_test.go` | `TestLimitsResolvePerKeyAcrossRuns` | `runs_tests.blood`: limits resolve per key across the looprails a file runs |
| `runs_test.go` | `TestLoadRunsErrors` | `runs_tests.blood`: load_runs reports a looprail that runs itself, an override with no agent and a missing looprail |
| `runs_test.go` | `TestWithOverrides` | `runs_tests.blood`: an override replaces the agents of the looprail for the items it matches |
| `runs_test.go` | `TestPassedInputs` | `runs_tests.blood`: a looprail step passes the inputs its looprail shares with the file |
| `script_test.go` | `TestScriptLoadRules` | `script_tests.blood`: each load rule of LRP-0047 fails a file that breaks it |
| `script_test.go` | `TestInputDecodesByKind` | `script_tests.blood`: a script step's input decodes by its kind |
| `script_test.go` | `TestScriptNeedsSpec127` | `script_tests.blood`: a script needs spec 1.2.7 |
| `script_test.go` | `TestScriptFileTextIsKeptForAContinuedRun` | `script_tests.blood`: a script file's text is kept for a continued run |
| `script_test.go` | `TestScriptLimitKeysParse` | `limits_tests.blood`: kind limits parse, default per CPU and key each kind |
| `script_test.go` | `TestAStarlarkScriptLoads` | `script_tests.blood`: a starlark script loads |
| `script_test.go` | `TestStarlarkLoadRules` | `script_tests.blood`: the starlark runtime's load rules |
| `script_test.go` | `TestStarlarkContinuedFileChecksTheSavedText` | `script_tests.blood`: a continued starlark file checks the saved text |
| `script_test.go` | `TestJQLoadRules` | `script_tests.blood`: the jq runtime's load rules |
| `scriptgate_test.go` | `TestScriptGateLoads` | `script_tests.blood`: a script-gate loads |
| `scriptgate_test.go` | `TestScriptGateUsesItsRuntime` | `script_tests.blood`: a script-gate uses its runtime |
| `scriptgate_test.go` | `TestScriptGateLoadRules` | `script_tests.blood`: each load rule of LRP-0048 fails a script-gate that breaks it |
| `scriptgate_test.go` | `TestScriptGateSendsItsRejectionAhead` | `script_tests.blood`: a script-gate sends its rejection ahead |
| `scriptgate_test.go` | `TestOnlyAScriptGatesRejectionTakesItsOnFail` | `script_tests.blood`: only a script-gate's rejection takes its on_fail |
| `sets_test.go` | `TestParseSet` | `sets_tests.blood`: a --set parses to what it changes |
| `sets_test.go` | `TestParseSetFile` | `sets_tests.blood`: a --set-file parses to the sets of each step |
| `sets_test.go` | `TestApplySets` | `sets_tests.blood`: apply_sets changes the agents of the steps the sets name |
| `sets_test.go` | `TestApplySetsIdleLimit` | `sets_tests.blood`: apply_sets sets idle_limit, unlimited too |
| `sets_test.go` | `TestApplySetsErrors` | `sets_tests.blood`: apply_sets refuses a step that is none or no agent step |
| `sets_test.go` | `TestApplySetsRefusesAModelAndACommandOnAStep` | `sets_tests.blood`: apply_sets refuses a model and a command on a step |
| `since_test.go` | `TestSinceGatesEachPlace` | `since_tests.blood`: since gates each place |
| `since_test.go` | `TestSinceLoadsAtTheDeclaredVersion` | `since_tests.blood`: since loads at the declared version |
| `since_test.go` | `TestEveryPlaceHasASince` | `since_tests.blood`: every place has a since |
| `since_test.go` | `TestRemovedFieldsAreNoPlaces` | `since_tests.blood`: removed fields are no places |
| `state_test.go` | `TestStateLoads` | `state_tests.blood`: the state loads in file order and starts from its defaults |
| `state_test.go` | `TestStateLoadsFromJSON` | `state_tests.blood`: the state loads from JSON |
| `state_test.go` | `TestStateInitialValues` | `state_tests.blood`: an entry with no default starts empty |
| `state_test.go` | `TestStateRules` | `state_tests.blood`: the rules of the state |
| `state_test.go` | `TestEachOverStateKnowsItsItems` | `state_tests.blood`: each over the state knows its items |
| `state_test.go` | `TestChangeState` | `state_tests.blood`: a change of the state is checked against its declaration |
| `state_test.go` | `TestAppendLeavesTheListItWasGiven` | `state_tests.blood`: an append leaves the list it was given |
| `state_test.go` | `TestStateFromAChildsOutputs` | `state_tests.blood`: a list from a looprail's state knows its items |
| `state_test.go` | `TestStateUpdateLoads` | `state_tests.blood`: a state_update lists its changes in the order they apply |
| `state_test.go` | `TestStateUpdateLoadsFromJSON` | `state_tests.blood`: a state_update loads from JSON |
| `state_test.go` | `TestStateUpdateRules` | `state_tests.blood`: the rules of a state_update |
| `state_test.go` | `TestStateUpdateAppendItemTypes` | `state_tests.blood`: an append fits the items of the list |
| `state_test.go` | `TestStateUpdateOnALooprailStep` | `state_tests.blood`: a looprail step's state_update takes its looprail's outputs |
| `state_test.go` | `TestApplyUpdate` | `state_tests.blood`: an update applies an output's value to the state |
| `tmpdirs_test.go` | `TestParseSize` | `tmpdirs_tests.blood`: a size is a number and a unit |
| `tmpdirs_test.go` | `TestTmpdirRules` | `tmpdirs_tests.blood`: tmpdir rules |
| `tmpdirs_test.go` | `TestTmpdirDefaults` | `tmpdirs_tests.blood`: tmpdir defaults |
| `version_test.go` | `TestParseVersion` | `version_tests.blood`: parse version reads MAJOR.MINOR.PATCH and nothing else |
| `version_test.go` | `TestCompareVersions` | `version_tests.blood`: versions compare by major, minor and patch |
| `version_test.go` | `TestSupportedBy` | `version_tests.blood`: a reader loads its own major up to its version |
| `version_test.go` | `TestSupportsCurrent` | `version_tests.blood`: this looprail reads its own spec and no newer minor |

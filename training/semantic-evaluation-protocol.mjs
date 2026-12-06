// Pre-test lock, selected using development metrics only. Changes require
// a new protocol version and must not be made in response to test scores.
export const semanticEvaluationProtocol=Object.freeze({
 schema:"financeos-semantic-evaluation-protocol-v1",
 selectedFromCommit:"68653b810aec195fdfed6aa6d19701b466a4f56d",
 selectionRun:47688951564,
 datasetSha256:"c6313cbf19134d74d4ddb6ed56f7c5d848b962cd3d669716f229373773bd1785",
 trainSha256:"0d47570c5e2c4fa71dcf14e1397ed2d9cbc077941852f9a45eb4b04d9c607c91",
 validationSha256:"8578844ee8aea83812b3c340b873e8636906f4b175617f4ce05becb1747f0948",
 testSha256:"9f309f19ce049777921e06c4a29a1a78c253b5004e378e95e155893b5e1335f2",
 splitCounts:Object.freeze({train:254,validation:72,test:72}),
 // Research screens, chosen before test inference. Not release gates.
 screens:Object.freeze({
   reference:Object.freeze({minimumCorrect:54,maximumUnsupportedAccepted:1}),
   conservative:Object.freeze({minimumAccepted:30,minimumAcceptedPrecisionNumerator:9,minimumAcceptedPrecisionDenominator:10,maximumUnsupportedAccepted:0})
 }),
 candidates:Object.freeze([
   Object.freeze({id:"reference",members:Object.freeze(["hybrid-baseline-repeat"]),policy:"raw-top-1"}),
   Object.freeze({id:"conservative",members:Object.freeze(["hybrid-baseline","hybrid-baseline-repeat","hybrid-mask","hybrid-mask-repeat","char-baseline","char-baseline-repeat","bayes-char","bayes-hybrid"]),
     policy:Object.freeze({id:"unanimous",minMargin:0,voteFraction:1})})
 ]),
 syntheticOnly:true,independentReview:false,testPreviouslyEvaluated:false,trainingApproved:false,deployable:false,executionAuthorized:false
});
export const lockedModelHashes=Object.freeze({
 "char-baseline":"3323b31cb9927ca888a79be026e516fb00983b67277e37c799b6aad51afc8c5b",
 "char-baseline-repeat":"3d9b1f4ae76eb8b2a2f4bccf3979b8fa2be390583f650d26b49c120055009d45",
 "hybrid-baseline":"b97ad2bad4709bf9fadde3531dfb3eb0548cd86b374ea127209f790c83cde460",
 "hybrid-baseline-repeat":"7ee241c7cad2e3b0449cbb7c42d04494e8ee8341bc7e91fdbb86642280f2d0d9",
 "hybrid-mask":"6d458909ce365910bd66d2441475dd5ab81752ac55c783bcdeba47caf3364f38",
 "hybrid-mask-repeat":"01be894c77008c35ffcc1bd2552535be635b83a035e2c0128526952d67ff6682",
 "bayes-char":"d690a963e4fcdea87bb651306f4574d255e0b2e484edb1926f6bad17cea72318",
 "bayes-hybrid":"c94a90e9c8b966692b88c5850050c05b7e2269b22ba9127b31c28d97105549e5"
});

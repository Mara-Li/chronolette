# Changelog

All notable changes to this project will be documented in this file. See [commit-and-tag-version](https://github.com/absolute-version/commit-and-tag-version) for commit guidelines.

## [1.4.0](https://github.com/Mara-Li/chronolette/compare/1.3.0...1.4.0) (2026-12-26)

### Features

* **menu:** enhance schedule panel with actions menu ([#5](https://github.com/Mara-Li/chronolette/issues/5)) ([196daa9](https://github.com/Mara-Li/chronolette/commit/196daa901dc1c99ffd0b306fa1ddb085606b0fee))

## [1.3.0](https://github.com/Mara-Li/chronolette/compare/1.2.0...1.3.0) (2026-12-21)

### Features

* add pnpm workspace configuration and update TypeScript module resolution ([7aa102e](https://github.com/Mara-Li/chronolette/commit/7aa102ee141a559079bf94011d7bfacc82644dab))
* better process for /schedule, adding wizard + rename bot ([#2](https://github.com/Mara-Li/chronolette/issues/2)) ([ee1e1c8](https://github.com/Mara-Li/chronolette/commit/ee1e1c8a2de2a9159521ec0f0148c5b8fa490528))
* **weather:** random weather with list management ([f5d0b16](https://github.com/Mara-Li/chronolette/commit/f5d0b1637ea2949b129112669618816e849842bf))

### Bug Fixes

* **cron:** only refresh the channels whose template uses the variable ([27aff3a](https://github.com/Mara-Li/chronolette/commit/27aff3a0c48e7551de74b3205b3dd2102cd1188f))

## [1.2.0](https://github.com/Mara-Li/narrakit/compare/1.1.2...1.2.0) (2026-03-15)


### Features

* add .npmrc configuration and update command integration types ([6909e5a](https://github.com/Mara-Li/narrakit/commit/6909e5a02d1a1602d80d0df75ca5b8abf4a92f6e))


### Bug Fixes

* switch << and >> to § because it is easier to use ([1b1fe5d](https://github.com/Mara-Li/narrakit/commit/1b1fe5d0f76a721d92c6c3a00d01195f856d1a50))
* version set to 0.0.0 ([14da48a](https://github.com/Mara-Li/narrakit/commit/14da48aeb13f9344d8fdbe4f78b7bd47455801cb))

## [1.1.2](https://github.com/Mara-Li/narrakit/compare/1.1.1...1.1.2) (2025-10-27)

## [1.1.1](https://github.com/Mara-Li/narrakit/compare/1.1.0...1.1.1) (2025-10-27)


### Bug Fixes

* locales in date and options commands ([2275622](https://github.com/Mara-Li/narrakit/commit/22756228894be25aaa868756b68d2bfe7ae29311))

## 1.1.0 (2025-10-27)


### Features

* add a limited map with 5 max entries per server to allows send and rename channel with template ([c0b90ab](https://github.com/Mara-Li/narrakit/commit/c0b90ab6c613f90e6df8f7c1b229004d31a3307e))
* add autorename function for channel ([89bd33d](https://github.com/Mara-Li/narrakit/commit/89bd33dbbc0d0dec8ca076413a752d86f3dc7f25))
* add channel template management with a maximum of 5 entries per server ([f6503ee](https://github.com/Mara-Li/narrakit/commit/f6503ee95220e8e34331a0e79024cbfea0f0653b))
* add example environment file and submodule for documentation ([2132d9e](https://github.com/Mara-Li/narrakit/commit/2132d9e954c358e1b920ca4e4b7c9141af76222c))
* add handleEdit function for editing schedules and improve error handling ([1f6ab8b](https://github.com/Mara-Li/narrakit/commit/1f6ab8bcaac2506c53d22ca420d046d501f44908))
* add localization support with English and French resources ([ac21491](https://github.com/Mara-Li/narrakit/commit/ac214910aa49638bda3711be2db5b43b90e5ad96))
* add logging for cron job execution and error handling in channel processing ([316735b](https://github.com/Mara-Li/narrakit/commit/316735b596a1088afe60b987004f7c2a4ff830ee))
* allow to pause variable ([620a3e3](https://github.com/Mara-Li/narrakit/commit/620a3e3da38b33f03433388597be144d3d3a0d7f))
* **biome:** add project domain configuration to linter settings ([3551008](https://github.com/Mara-Li/narrakit/commit/35510080ce706958458727d95b949688ad8e201b))
* **buffer:** implement buffer management for scheduled events and add schedule creation and deletion functions ([1caaa37](https://github.com/Mara-Li/narrakit/commit/1caaa37d904b6ffadcd3f143366f219eb55be3e8))
* **build:** integrate esbuild plugins for improved import handling and add tsconfig support ([04f6164](https://github.com/Mara-Li/narrakit/commit/04f61646730526976b60312b6e42b841200710cd))
* **client:** implement EClient class with Enmap for variables and recurring events ([ae01086](https://github.com/Mara-Li/narrakit/commit/ae0108662dec86b9c506a265f725fa9f28a46423))
* **client:** replace Djs.Client with EClient for enhanced functionality ([63bdd75](https://github.com/Mara-Li/narrakit/commit/63bdd75c73c98fa3f34d6a7fe380748b223f2cca))
* **count:** enhance count command with integer option and default template updates ([66eb5d8](https://github.com/Mara-Li/narrakit/commit/66eb5d8f76a76e736a3b2642645fe2f43bb30108))
* **count:** implement count command with settings management and localization support ([63334d5](https://github.com/Mara-Li/narrakit/commit/63334d54cfe2ddc8d3de11eb0fa67af1a760d0cb))
* **cron:** add cron validation for count and weather commands with error handling ([52c1d11](https://github.com/Mara-Li/narrakit/commit/52c1d1139591409ecee86de6ba0af3f9fb951613))
* **cron:** implement cron job functionality for count and date templates with localization support ([7e51883](https://github.com/Mara-Li/narrakit/commit/7e51883ef734a4a766bf5d857784a2e019d7e255))
* **cron:** refactor job management to use separate CountJobs and DateJobs maps ([2487fc9](https://github.com/Mara-Li/narrakit/commit/2487fc999e7d16d8237383588d95c13b0b20125a))
* **date:** add date configuration command with localization support ([a48ceee](https://github.com/Mara-Li/narrakit/commit/a48ceeef5a693bcf73f635d5a2b10d16136d280d))
* **date:** enhance date handling with stable timezone and fallback logic ([ecd8dee](https://github.com/Mara-Li/narrakit/commit/ecd8dee4b3b05f06fd934e1023674ef58fe40315))
* **discord:** extend SlashCommand builders with localization support ([c3866ce](https://github.com/Mara-Li/narrakit/commit/c3866cecdd2fec5d313b26ac758875b233d45ee7))
* enhance weather command with locale normalization and error handling ([58aeace](https://github.com/Mara-Li/narrakit/commit/58aeacea5b0eb72a99960dbd950a322988a3a38a))
* **events:** add onQuit event handler to manage client shutdown ([70ae632](https://github.com/Mara-Li/narrakit/commit/70ae632c46d7d4863a8fe800ef6ef25f4e454752))
* **globalSettings:** add global settings command for timezone and language configuration ([4acafeb](https://github.com/Mara-Li/narrakit/commit/4acafeb82355331507216b5e4d2836079db7567f))
* implement createEvent function and refactor event handling logic ([700c206](https://github.com/Mara-Li/narrakit/commit/700c206807d0939c5b9cf67f42d19794fcda7c10))
* improve schedule management with entry validation and location addition ([75b4db7](https://github.com/Mara-Li/narrakit/commit/75b4db767bcd017577c3342e8a841cbabfd5ca54))
* improve schedule management with updates and validations for event editing ([5bb30eb](https://github.com/Mara-Li/narrakit/commit/5bb30eb2504744b5793980d265ae7ab42465969f))
* **interaction:** add cancel functionality to alt wizard and improve error handling ([abc1d76](https://github.com/Mara-Li/narrakit/commit/abc1d7620d5a1858f50279a4239825bfc3a59745))
* **interface:** add optional description field to EventData type ([68954de](https://github.com/Mara-Li/narrakit/commit/68954deb19ba5cd3ba6c6a644b0f9109eb4e29ef))
* **interface:** clarify scheduleId usage in EventGuildData type comments ([09de49f](https://github.com/Mara-Li/narrakit/commit/09de49fe24e67dcfee4b7403724b98c10480d5e6))
* **interface:** rename guildId to scheduleId for improved clarity and consistency ([1a54ed7](https://github.com/Mara-Li/narrakit/commit/1a54ed78e7bf3fa54d5141006ad2823b0ecdbf3d))
* **localization:** add count configuration title in English and French ([99eceed](https://github.com/Mara-Li/narrakit/commit/99eceed185db136fa1fe9b92c3068381d616b86d))
* **localization:** refactor language handling to use tFn for improved consistency ([d30f478](https://github.com/Mara-Li/narrakit/commit/d30f47856cca028dbd9ab2225dccb60689ce9d85))
* **package:** rename bot from 'my-discord-bot' to 'narrakit' and update related scripts ([3b65803](https://github.com/Mara-Li/narrakit/commit/3b65803afa42817944f2d61f632e05be9e431b4d))
* rename project from Narrakit to Chronolette and update related configurations ([bad674b](https://github.com/Mara-Li/narrakit/commit/bad674b4b81519d0ccb7e41330dbaecfd26a4f0f))
* reset weather cron and current value when cron is set to "/" ([4213b04](https://github.com/Mara-Li/narrakit/commit/4213b0456db050a7e46937cd2c2fbeb201f11e8a))
* **schedule:** add minimum future blocks configuration for event creation ([ebafddd](https://github.com/Mara-Li/narrakit/commit/ebafddde1a90a185d043b8dc42f0d57bf5bcbc52))
* **schedule:** add scheduling commands and modal for event management ([2dd447c](https://github.com/Mara-Li/narrakit/commit/2dd447ca58d85454dcf0a6d38609a57be1cdffe4))
* **schedule:** enhance scheduling with location and banner support ([85d0013](https://github.com/Mara-Li/narrakit/commit/85d00139d0091d956357ac48693e57f16e28a0a3))
* **schedule:** implement bulk cancellation of scheduled events and improve date handling ([7c9acfd](https://github.com/Mara-Li/narrakit/commit/7c9acfd8c3a4ca98133a3c02c21f14d099c305a7))
* **settings:** refactor command handlers to utilize centralized settings retrieval and localization ([16e876b](https://github.com/Mara-Li/narrakit/commit/16e876bd4e40f3611d04218c6993552eae93c8fe))
* **template:** add computeAtStart option for count and weather templates ([ffe56b1](https://github.com/Mara-Li/narrakit/commit/ffe56b102f6835a49e6da76c20bbd27705057420))
* **template:** add start parameter to processTemplate for improved template processing ([50986de](https://github.com/Mara-Li/narrakit/commit/50986ded04c57665e57f3bbf079e8e7a905230a2))
* **template:** enhance getOptions function to support legacy data for count, date, and weather templates ([fb261be](https://github.com/Mara-Li/narrakit/commit/fb261be7b643d9e9d6757163edaa4605edaa6565))
* **template:** implement processTemplate function for dynamic template processing ([90805cd](https://github.com/Mara-Li/narrakit/commit/90805cdd3e2b51541eaad9bb74d90e5396602da2))
* update localization files and enhance global settings structure ([382341e](https://github.com/Mara-Li/narrakit/commit/382341e3778a6b2d1b85dbc8fcde91c35fe0d59c))
* **weather:** add weather command with localization support and configuration options ([0aaa13a](https://github.com/Mara-Li/narrakit/commit/0aaa13a5e464318eb14afbdfe8a49c20d4965b79))
* **weather:** enhance weather text replacement for short and long templates ([59023f7](https://github.com/Mara-Li/narrakit/commit/59023f7f041759e0276bac2dd4e75005cf918895))
* **weather:** implement weather command with localization and default templates ([73864ee](https://github.com/Mara-Li/narrakit/commit/73864ee53532a4957e67624e5e78b2277daf5bca))
* **weather:** update weather command description and localization support ([c90e8d0](https://github.com/Mara-Li/narrakit/commit/c90e8d0e846d4b40459a80dbd301e57a674702d6))


### Bug Fixes

* Add duplicate label management to altScheduleWizard and update error messages. ([56e7942](https://github.com/Mara-Li/narrakit/commit/56e794209acb44611707bebd5dc2a2e87b7f6b3e))
* correct comment formatting in example environment file ([a5e4804](https://github.com/Mara-Li/narrakit/commit/a5e4804a6b9e84d3e76da7633e183ee2a4f08a9d))
* enhance getWeather command with improved localization and error handling ([51b1483](https://github.com/Mara-Li/narrakit/commit/51b14830589c2c4f82a760eafa03304934c41903))
* mettre à jour le commit du sous-projet dans la documentation ([c351df2](https://github.com/Mara-Li/narrakit/commit/c351df2e313e6c6b0ec9e2f563dde0457bc5f06f))
* remove buttons from interaction message in altWizardNext function ([2aaef2b](https://github.com/Mara-Li/narrakit/commit/2aaef2b56328a73b896ce573d64a80526a224ae6))
* remove required flag for weather location input in set function ([058309a](https://github.com/Mara-Li/narrakit/commit/058309a4fe8399dfdad50a2795dbdf317c9a6b0d))
* remove required flag for weather location input in set function ([f4ae84c](https://github.com/Mara-Li/narrakit/commit/f4ae84ce751d7ad961d3915316e0a7a243dca507))
* return the error when the location is not found ([47e0cff](https://github.com/Mara-Li/narrakit/commit/47e0cfffeacd039512086f5a0cbb62879c3c06ee))

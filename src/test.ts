// Test entry point (angular.json "test" > "main"): the builder's default setup, plus the providers every
// spec needs because app.config.ts provides them in the real app.
import {getTestBed, TestBed} from '@angular/core/testing';
import {BrowserTestingModule, platformBrowserTesting} from '@angular/platform-browser/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {provideTranslateService} from '@ngx-translate/core';
import {provideOAuthClient} from 'angular-oauth2-oidc';
import {provideSwimResultsApi} from '@swimresults/angular';
import {environment} from './environments/environment';

getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting(), {
    errorOnUnknownElements: true,
    errorOnUnknownProperties: true,
});

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [
            provideHttpClient(),
            provideHttpClientTesting(),
            provideRouter([]),
            provideTranslateService(),
            provideOAuthClient(),
            provideSwimResultsApi({apiUrls: environment.api_urls}),
        ]
    });
});
